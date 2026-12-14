// Server-only. Challenge disputes and judging (rules and settings in app/lib/challengeDisputes.js).
// Imported only from app/api/** route handlers.
//
// Everything lives in Redis next to the challenge data: one record per dispute in DISPUTES_KEY.
// There's no scheduler: processDisputes() runs on app loads (the challenges state call) and moves
// disputes along — replacing judges who didn't vote in time and making a vote final once its appeal
// window has passed.
//
// Locks: every change to a challenge's disputes runs under `dispute:<challengeId>` (the first lock
// in the order, locks.js), so two filings, votes or deadline checks can't interleave, and the
// challenge can't be finalized (placement points paid) while a dispute is being filed.
import { randomInt, randomUUID } from "node:crypto";
import { getRedis, DISPUTES_KEY, disputeInboxKey } from "@/app/lib/kv";
import {
  addPoints,
  getAllParticipants,
  getChallenge,
  getParticipant,
  invalidateRealResult,
  isFinalized,
  isFinished,
  notify,
  placementsPayableAt,
  realResultSnapshot,
  saveParticipant,
  userIdFromEntryId,
} from "@/app/lib/server/challengeStore";
import { withLock, withUserLock } from "@/app/lib/server/locks";
import { isChallengeEnded } from "@/app/lib/challengeDates";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import {
  APPEAL_WINDOW_HOURS,
  DISPUTE_STAKE_POINTS,
  HOUR_MS,
  JUDGE_COUNT,
  JUDGE_REWARD_POINTS,
  JUDGE_VOTE_HOURS,
  MAJORITY,
  MAX_REASON_LENGTH,
  OPEN_STATUSES,
  REJECTED,
  UPHELD,
  VOTE_NOT_VALID,
  VOTE_VALID,
} from "@/app/lib/challengeDisputes";

export class DisputeError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

const withDisputeLock = (challengeId, fn) => withLock(`dispute:${challengeId}`, fn, { ttlMs: 30_000, waitMs: 8_000 });

// --- storage ----------------------------------------------------------------------------------

export async function getDisputes() {
  return Object.values((await getRedis().hgetall(DISPUTES_KEY)) || {});
}

async function getDispute(id) {
  return (await getRedis().hget(DISPUTES_KEY, id)) || null;
}

async function saveDispute(d) {
  await getRedis().hset(DISPUTES_KEY, { [d.id]: d });
}

// Active judge seats: assigned, not replaced.
const activeSeats = (d) => d.judges.filter((j) => !j.replacedAt && !j.closedAt);

// --- notifications (follow the member's "Disputes and judging" setting) -----------------------

// Queued, then delivered by deliverDisputeNotices when the member next opens the app: that's when
// their settings can be read (as them).
async function queueNotice(userId, notice) {
  const id = `dn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await getRedis().hset(disputeInboxKey(userId), { [id]: notice });
}

// `prefs` from getNotificationPrefs: null (couldn't read) keeps them queued for next time.
export async function deliverDisputeNotices(userId, prefs) {
  if (!prefs) return;
  const redis = getRedis();
  const key = disputeInboxKey(userId);
  const queued = (await redis.hgetall(key)) || {};
  const ids = Object.keys(queued).sort();
  if (ids.length === 0) return;
  if (prefs.challengeDisputeUpdates) {
    for (const id of ids) await notify(userId, queued[id]);
  }
  await redis.hdel(key, ...ids);
}

// --- who can do what --------------------------------------------------------------------------

// Members who finished the challenge (and weren't removed), by user id.
async function finishersOf(challenge) {
  const participants = (await getAllParticipants()).filter((p) => p.challengeId === challenge.id);
  return participants.filter((p) => !p.disqualified && !p.disputeHidden && isFinished(challenge, p));
}

function pickRandom(list, count) {
  const pool = [...list];
  const picked = [];
  while (picked.length < count && pool.length) picked.push(pool.splice(randomInt(pool.length), 1)[0]);
  return picked;
}

// The dispute window for a challenge: { closesAt, open }.
export async function disputeWindow(challenge, now = Date.now()) {
  const closesAt = placementsPayableAt(challenge);
  if (closesAt == null || isTrainingChallenge(challenge)) return { closesAt: null, open: false };
  const open = isChallengeEnded(challenge, now) && now < closesAt && !(await isFinalized(challenge.id));
  return { closesAt, open };
}

// --- filing -----------------------------------------------------------------------------------

export async function fileDispute(challenge, requester, { accusedEntryId, reason }) {
  const accusedId = userIdFromEntryId(accusedEntryId);
  const text = typeof reason === "string" ? reason.trim().slice(0, MAX_REASON_LENGTH) : "";
  if (!accusedId) throw new DisputeError("Pick a member's result to dispute.", 400);
  if (accusedId === requester.userId) throw new DisputeError("You can't dispute your own result.", 400);
  if (text.length < 5) throw new DisputeError("Write a short reason.", 400);

  const created = await withDisputeLock(challenge.id, async () => {
    const window = await disputeWindow(challenge);
    if (!window.open) throw new DisputeError("Disputes for this challenge are closed.");
    const mine = await getParticipant(challenge.id, requester.userId);
    if (!mine || mine.disqualified || !isFinished(challenge, mine)) {
      throw new DisputeError("Only members who finished this challenge can dispute a result.", 403);
    }
    const disputes = (await getDisputes()).filter((d) => d.challengeId === challenge.id);
    if (disputes.some((d) => d.requesterId === requester.userId)) {
      throw new DisputeError("You've already disputed a result in this challenge.");
    }
    if (disputes.some((d) => d.accusedId === accusedId && OPEN_STATUSES.has(d.status))) {
      throw new DisputeError("That result is already under review.");
    }
    const accused = await getParticipant(challenge.id, accusedId);
    if (!accused || accused.score == null || accused.disqualified || accused.disputeHidden) {
      throw new DisputeError("That result isn't on the leaderboard.", 404);
    }

    const now = Date.now();
    const pool = (await finishersOf(challenge)).filter((p) => p.userId !== requester.userId && p.userId !== accusedId);
    const judges = pickRandom(pool, JUDGE_COUNT);
    const enoughJudges = judges.length === JUDGE_COUNT;
    const d = {
      id: randomUUID().slice(0, 12),
      challengeId: challenge.id,
      challengeTitle: challenge.title,
      requesterId: requester.userId,
      requesterName: mine.name,
      requesterEmail: requester.email || null,
      accusedId,
      accusedName: accused.name,
      accusedInitials: accused.initials,
      reason: text,
      createdAt: new Date(now).toISOString(),
      status: enoughJudges ? "judging" : "admin",
      adminReason: enoughJudges ? null : "Not enough members finished this challenge to judge it.",
      judges: enoughJudges ? judges.map((p) => ({ userId: p.userId, assignedAt: now, vote: null })) : [],
      decision: null,
      decidedAt: null,
      appealDeadline: null,
      appeal: null,
      final: null,
    };
    await saveDispute(d);
    return d;
  });

  await queueNotice(accusedId, {
    title: `Your result is under review: ${challenge.title}`,
    body: "A member disputed your result. Other members who finished the challenge will review your evidence. We'll let you know the outcome.",
    action: { type: "open_challenge", challengeId: challenge.id },
  });
  for (const j of created.judges) await queueJudgeNotice(j.userId, challenge);
  return created;
}

async function queueJudgeNotice(userId, challenge) {
  await queueNotice(userId, {
    title: `You've been picked to judge: ${challenge.title}`,
    body: `A result in this challenge was disputed. Look at the evidence and vote within ${JUDGE_VOTE_HOURS} hours. You earn ${JUDGE_REWARD_POINTS} point${JUDGE_REWARD_POINTS === 1 ? "" : "s"} for voting.`,
    action: { type: "open_judging" },
  });
}

// --- voting -----------------------------------------------------------------------------------

export async function castVote(disputeId, judgeId, vote) {
  if (vote !== VOTE_VALID && vote !== VOTE_NOT_VALID) throw new DisputeError("Vote Valid or Not valid.", 400);
  const existing = await getDispute(disputeId);
  if (!existing) throw new DisputeError("Dispute not found.", 404);
  return withDisputeLock(existing.challengeId, async () => {
    const d = await getDispute(disputeId);
    const seat = d && activeSeats(d).find((j) => j.userId === judgeId);
    if (!d || d.status !== "judging" || !seat) throw new DisputeError("This vote is closed.");
    if (seat.vote) throw new DisputeError("You've already voted.");
    seat.vote = vote;
    seat.votedAt = Date.now();
    await saveDispute(d);
    const challenge = getChallenge(d.challengeId);
    await addPoints(judgeId, JUDGE_REWARD_POINTS, { reason: "judged_dispute", challenge });

    const notValid = d.judges.filter((j) => j.vote === VOTE_NOT_VALID).length;
    const valid = d.judges.filter((j) => j.vote === VOTE_VALID).length;
    if (notValid >= MAJORITY) await decide(d, UPHELD);
    else if (valid >= MAJORITY) await decide(d, REJECTED);
    return d;
  });
}

// The judges decided. Under the dispute lock. Upheld: hide the result from the leaderboard while
// it can be appealed (nothing taken yet). Both sides are told and can appeal.
async function decide(d, decision, now = Date.now()) {
  d.status = "decided";
  d.decision = decision;
  d.decidedAt = now;
  d.appealDeadline = now + APPEAL_WINDOW_HOURS * HOUR_MS;
  for (const j of activeSeats(d)) if (!j.vote) j.closedAt = now; // majority reached without them
  await saveDispute(d);
  if (decision === UPHELD) await setHidden(d, true);

  const until = new Date(d.appealDeadline).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const action = { type: "open_challenge", challengeId: d.challengeId };
  await queueNotice(d.requesterId, {
    title: `Judges ${decision === UPHELD ? "upheld" : "rejected"} your dispute`,
    body:
      decision === UPHELD
        ? `The judges agreed the result you disputed in ${d.challengeTitle} isn't valid. It's final once the appeal window closes (${until} CT).`
        : `The judges found the result you disputed in ${d.challengeTitle} valid. If this stands you lose ${DISPUTE_STAKE_POINTS} points. You can appeal until ${until} CT.`,
    action,
  });
  await queueNotice(d.accusedId, {
    title: decision === UPHELD ? "Judges found your result not valid" : "Judges found your result valid",
    body:
      decision === UPHELD
        ? `Your result in ${d.challengeTitle} was found not valid and is hidden from the leaderboard. You can appeal until ${until} CT; after that it's removed and you lose the points from this challenge, plus 1.`
        : `Your result in ${d.challengeTitle} stands. It's final once the appeal window closes (${until} CT).`,
    action,
  });
}

async function setHidden(d, hidden) {
  await withUserLock(d.accusedId, async () => {
    const p = await getParticipant(d.challengeId, d.accusedId);
    if (p && Boolean(p.disputeHidden) !== hidden) await saveParticipant({ ...p, disputeHidden: hidden });
  });
}

// --- appeals + admin --------------------------------------------------------------------------

export async function fileAppeal(disputeId, userId, reason) {
  const existing = await getDispute(disputeId);
  if (!existing) throw new DisputeError("Dispute not found.", 404);
  return withDisputeLock(existing.challengeId, async () => {
    const d = await getDispute(disputeId);
    const side = d.requesterId === userId ? "requester" : d.accusedId === userId ? "accused" : null;
    if (!side) throw new DisputeError("Dispute not found.", 404);
    if (d.status !== "decided" || Date.now() >= d.appealDeadline) throw new DisputeError("The appeal window is closed.");
    d.status = "admin";
    d.appeal = {
      by: side,
      reason: typeof reason === "string" ? reason.trim().slice(0, MAX_REASON_LENGTH) : "",
      at: new Date().toISOString(),
    };
    await saveDispute(d);
    return d;
  });
}

// The admin's decision on an appeal (or a dispute with too few judges). Final.
export async function adminDecide(disputeId, outcome, adminEmail) {
  if (outcome !== UPHELD && outcome !== REJECTED) throw new DisputeError("Decide upheld or rejected.", 400);
  const existing = await getDispute(disputeId);
  if (!existing) throw new DisputeError("Dispute not found.", 404);
  return withDisputeLock(existing.challengeId, async () => {
    const d = await getDispute(disputeId);
    if (d.status !== "admin") throw new DisputeError("This dispute isn't waiting for you.");
    await finalize(d, outcome, { by: "admin", adminEmail });
    return d;
  });
}

// Applies the final outcome. Under the dispute lock.
async function finalize(d, outcome, { by, adminEmail = null }) {
  const challenge = getChallenge(d.challengeId);
  let penalty = null;
  if (outcome === UPHELD) {
    // Removes the result, every point from the challenge, plus the 1-point invalid penalty.
    penalty = challenge
      ? await invalidateRealResult(challenge, d.accusedId, { reviewedBy: adminEmail || "judges", silent: true, source: "dispute" })
      : null;
  } else {
    await setHidden(d, false);
    await addPoints(d.requesterId, -DISPUTE_STAKE_POINTS, { reason: "dispute_rejected", challenge });
  }
  d.status = "closed";
  d.final = { outcome, by, adminEmail, at: new Date().toISOString() };
  await saveDispute(d);

  const decidedBy = by === "admin" ? "After review, the final decision" : "The judges' decision is now final:";
  const action = { type: "open_challenge", challengeId: d.challengeId };
  await queueNotice(d.requesterId, {
    title: `Dispute ${outcome === UPHELD ? "upheld" : "rejected"}: ${d.challengeTitle}`,
    body:
      outcome === UPHELD
        ? `${decidedBy} the result you disputed was removed. You don't lose any points.`
        : `${decidedBy} the result you disputed stands, so ${DISPUTE_STAKE_POINTS} points were taken from your total.`,
    action,
  });
  await queueNotice(d.accusedId, {
    title: outcome === UPHELD ? `Result removed: ${d.challengeTitle}` : `Your result stands: ${d.challengeTitle}`,
    body:
      outcome === UPHELD
        ? `${decidedBy} your result wasn't valid. It was removed, and you lost ${
            penalty ? `the ${penalty.earned} point${penalty.earned === 1 ? "" : "s"} from this challenge plus 1` : "the points from this challenge plus 1"
          }.`
        : `${decidedBy} your result is valid and stays on the leaderboard.`,
    action,
  });
}

// --- deadlines (runs on app loads) ------------------------------------------------------------

// Replaces judges who didn't vote in time, sends stuck disputes to the admin, and makes votes final
// once their appeal window has passed. Never throws: a page load shouldn't fail over this.
export async function processDisputes(now = Date.now()) {
  let open;
  try {
    open = (await getDisputes()).filter(
      (d) =>
        (d.status === "judging" && activeSeats(d).some((j) => !j.vote && now - j.assignedAt >= JUDGE_VOTE_HOURS * HOUR_MS)) ||
        (d.status === "decided" && now >= d.appealDeadline)
    );
  } catch (err) {
    console.error("Couldn't read disputes", err);
    return;
  }
  for (const stale of open) {
    try {
      await withDisputeLock(stale.challengeId, async () => {
        const d = await getDispute(stale.id);
        if (!d) return;
        if (d.status === "decided" && now >= d.appealDeadline) {
          await finalize(d, d.decision, { by: "vote" });
          return;
        }
        if (d.status !== "judging") return;
        const challenge = getChallenge(d.challengeId);
        const late = activeSeats(d).filter((j) => !j.vote && now - j.assignedAt >= JUDGE_VOTE_HOURS * HOUR_MS);
        if (late.length === 0 || !challenge) return;
        const used = new Set([d.requesterId, d.accusedId, ...d.judges.map((j) => j.userId)]);
        const pool = (await finishersOf(challenge)).filter((p) => !used.has(p.userId));
        const replacements = pickRandom(pool, late.length);
        for (const seat of late) seat.replacedAt = now;
        if (replacements.length < late.length) {
          d.status = "admin";
          d.adminReason = "Judges didn't vote in time and there was nobody left to replace them.";
          await saveDispute(d);
          return;
        }
        for (const p of replacements) d.judges.push({ userId: p.userId, assignedAt: now, vote: null });
        await saveDispute(d);
        for (const p of replacements) await queueJudgeNotice(p.userId, challenge);
      });
    } catch (err) {
      console.error("Couldn't move a dispute along; will retry", stale.id, err);
    }
  }
}

// --- views ------------------------------------------------------------------------------------

// What a party sees about their dispute. The accused never sees who filed it; nobody sees who judged.
function partyView(d, userId, now = Date.now()) {
  const side = d.requesterId === userId ? "requester" : "accused";
  return {
    id: d.id,
    side,
    ...(side === "requester" ? { accusedName: d.accusedName, reason: d.reason } : {}),
    status: d.status,
    decision: d.decision,
    appealDeadline: d.appealDeadline,
    canAppeal: d.status === "decided" && now < d.appealDeadline,
    appealed: Boolean(d.appeal),
    votesIn: d.judges.filter((j) => j.vote).length,
    final: d.final ? { outcome: d.final.outcome, by: d.final.by } : null,
  };
}

// Everything the challenge page needs for the signed-in member.
export async function challengeDisputeView(challenge, userId) {
  const now = Date.now();
  const window = await disputeWindow(challenge, now);
  const disputes = (await getDisputes()).filter((d) => d.challengeId === challenge.id);
  const mine = userId ? await getParticipant(challenge.id, userId) : null;
  const filed = disputes.find((d) => d.requesterId === userId) || null;
  return {
    window,
    finalized: await isFinalized(challenge.id),
    canDispute: Boolean(window.open && mine && !mine.disqualified && isFinished(challenge, mine) && !filed),
    mine: filed ? partyView(filed, userId, now) : null,
    againstMe: disputes.filter((d) => d.accusedId === userId).map((d) => partyView(d, userId, now)),
    // Results under review, so the leaderboard can say so (no names of who filed).
    underReview: disputes.filter((d) => OPEN_STATUSES.has(d.status)).map((d) => `u_${d.accusedId}`),
  };
}

// The cases a member has been picked to judge (still open), with the evidence.
export async function judgingFor(userId) {
  const cases = [];
  for (const d of await getDisputes()) {
    const seat = d.judges.find((j) => j.userId === userId && !j.replacedAt);
    if (!seat) continue;
    const open = d.status === "judging" && !seat.closedAt && !seat.vote;
    if (!open && !seat.vote) continue;
    const challenge = getChallenge(d.challengeId);
    const p = await getParticipant(d.challengeId, d.accusedId);
    cases.push({
      id: d.id,
      challengeId: d.challengeId,
      challengeTitle: d.challengeTitle,
      unit: challenge?.unit || "",
      goal: challenge?.goal || null,
      accusedName: d.accusedName,
      accusedInitials: d.accusedInitials,
      reason: d.reason,
      open,
      myVote: seat.vote,
      voteBy: seat.assignedAt + JUDGE_VOTE_HOURS * HOUR_MS,
      status: d.status,
      evidence: p ? realResultSnapshot(d.challengeId, d.accusedId, p) : null,
    });
  }
  return cases.sort((a, b) => Number(b.open) - Number(a.open) || a.voteBy - b.voteBy);
}

export async function openJudgingCount(userId) {
  return (await getDisputes()).filter(
    (d) => d.status === "judging" && activeSeats(d).some((j) => j.userId === userId && !j.vote)
  ).length;
}

// The admin queue: disputes waiting for the admin, then the most recent others.
export async function adminDisputes() {
  const all = await getDisputes();
  const withEvidence = [];
  for (const d of all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100)) {
    const p = await getParticipant(d.challengeId, d.accusedId);
    withEvidence.push({
      ...d,
      unit: getChallenge(d.challengeId)?.unit || "",
      votes: { valid: d.judges.filter((j) => j.vote === VOTE_VALID).length, notValid: d.judges.filter((j) => j.vote === VOTE_NOT_VALID).length },
      judges: undefined,
      evidence: p ? realResultSnapshot(d.challengeId, d.accusedId, p) : null,
    });
  }
  return withEvidence.sort((a, b) => Number(b.status === "admin") - Number(a.status === "admin"));
}
