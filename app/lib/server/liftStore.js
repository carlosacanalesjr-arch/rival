// Server-only. Olympic Weightlifting PR tracking (the rules are in app/lib/liftLog.js).
// Imported only from app/api/** route handlers and other server stores.
//
// Each lift + rep max is a personal challenge (testCatalog.js); a member's logs live on their
// participant record for it, like every training log. What's kept here as well:
//   liftAwardsKey(userId)  the monthly PR points paid ("YYYY-MM" -> award) and the badges announced
//   LIFT_DISPUTES_KEY      disputes of PR videos (decided by the admin, with the PR video review)
//
// Locks: everything that changes a member's lift logs or PR points runs under their user lock
// (locks.js). The functions marked "under the lock" expect the caller to hold it.
import { randomUUID } from "node:crypto";
import { getRedis, liftAwardsKey, LIFT_DISPUTES_KEY, PARTICIPANTS_KEY } from "@/app/lib/kv";
import {
  addPoints,
  getAllParticipants,
  getChallenge,
  getParticipant,
  INVALID_PENALTY,
  notify,
  participantKey,
  saveParticipant,
} from "@/app/lib/server/challengeStore";
import { withUserLock } from "@/app/lib/server/locks";
import { recordActivity } from "@/app/lib/server/socialStore";
import { currentCatalogChallenges } from "@/app/lib/testCatalog";
import { DISPUTE_STAKE_POINTS, MAX_REASON_LENGTH } from "@/app/lib/challengeDisputes";
import { MAX_LOGS_PER_CHALLENGE } from "@/app/lib/strengthChallenges";
import {
  BADGES,
  PR_POINTS,
  REVIEW_PR_VIDEOS,
  formatKg,
  isLiftLog,
  liftHistory,
  liftSummary,
  monthLabel,
  monthOf,
} from "@/app/lib/liftLog";
import { centralToday } from "@/app/lib/hundredDays";

export class LiftError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

// Every lift challenge (the built-in lifts and the admin's complexes).
export const liftChallenges = () => currentCatalogChallenges().filter(isLiftLog);

// The member's lift records: [{ challenge, logs, p }].
async function liftRecords(userId) {
  const challenges = liftChallenges();
  if (challenges.length === 0) return [];
  const rows = await getRedis().hmget(PARTICIPANTS_KEY, ...challenges.map((c) => participantKey(c.id, userId)));
  const list = Array.isArray(rows) ? rows : challenges.map((c) => rows?.[participantKey(c.id, userId)]);
  return challenges
    .map((challenge, i) => ({ challenge, p: list[i] || null }))
    .filter((r) => r.p)
    .map((r) => ({ ...r, logs: Array.isArray(r.p.logs) ? r.p.logs : [] }));
}

async function readAwards(userId) {
  return (await getRedis().hgetall(liftAwardsKey(userId))) || {};
}

// "earned" | "pending" | "none" for one month.
function monthStatus(summary, awards, month) {
  if (awards[month]) return "earned";
  const m = summary.months[month];
  if (m?.earned) return "earned";
  return m?.pending ? "pending" : "none";
}

// The month's points with the summary: pays months that now count (approved, or review off), and
// takes back months that no longer do (their only PR video rejected or deleted). Announces new
// badges once. Under the lock. Returns { summary, awards, paid: [months], takenBack: [months], newBadges }.
export async function settleLiftMonths(userId) {
  const records = await liftRecords(userId);
  const summary = liftSummary(records);
  const awards = await readAwards(userId);
  const redis = getRedis();
  const paid = [];
  const takenBack = [];
  for (const [month, m] of Object.entries(summary.months)) {
    if (!m.earned || awards[month]) continue;
    const ref = m.logs[0];
    const challenge = { id: ref.challengeId, title: `${monthLabel(month)} lifts` };
    await addPoints(userId, PR_POINTS, { reason: "lift_pr_month", challenge });
    awards[month] = { points: PR_POINTS, awardedAt: new Date().toISOString(), challengeId: ref.challengeId, logId: ref.logId };
    await redis.hset(liftAwardsKey(userId), { [month]: awards[month] });
    paid.push(month);
  }
  for (const [month, award] of Object.entries(awards)) {
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    if (summary.months[month]?.earned) continue;
    await addPoints(userId, -award.points, {
      reason: "lift_pr_removed",
      challenge: { id: award.challengeId, title: `${monthLabel(month)} lifts` },
      takeBack: award.points,
    });
    await redis.hdel(liftAwardsKey(userId), month);
    delete awards[month];
    takenBack.push(month);
  }
  // Badges, each announced once (notification + Friends feed).
  const announced = new Set(Array.isArray(awards.badges) ? awards.badges : []);
  const newBadges = summary.badges.filter((b) => !announced.has(b));
  if (newBadges.length) {
    await redis.hset(liftAwardsKey(userId), { badges: [...announced, ...newBadges] });
    for (const key of newBadges) {
      const badge = BADGES.find((b) => b.key === key);
      await notify(userId, { title: `${badge.title} badge`, body: `${badge.detail}. It's on your profile.`, action: { type: "open_challenges" } });
      await recordActivity(userId, { kind: "badge", title: `Earned the ${badge.title} badge`, detail: "Olympic Weightlifting", ref: `liftbadge:${key}` });
    }
  }
  return { summary, awards, paid, takenBack, newBadges };
}

export const settleLiftMonthsLocked = (userId) => withUserLock(userId, () => settleLiftMonths(userId));

// What the member's lift pages show: the badges, and this month's PR points.
export async function liftStatus(userId, now = Date.now()) {
  const records = await liftRecords(userId);
  const summary = liftSummary(records);
  const awards = await readAwards(userId);
  const month = monthOf(centralToday(now));
  return {
    badges: summary.badges,
    prCount: summary.prs.length,
    month,
    monthLabel: monthLabel(month),
    monthStatus: monthStatus(summary, awards, month),
    points: PR_POINTS,
    reviewed: REVIEW_PR_VIDEOS,
    earnedMonths: Object.keys(awards).filter((k) => /^\d{4}-\d{2}$/.test(k)).sort(),
  };
}

// --- logging ----------------------------------------------------------------------------------

// Adds a log (under the lock). `log`: { id, value (kg), date, entered, bodyweightKg, video?, proof }.
// Returns { updated, entry } where entry is the log as the history reads it (baseline / pr).
export async function addLiftLog(challenge, userId, log) {
  const p = await getParticipant(challenge.id, userId);
  if (!p) throw new LiftError("Join this lift first.");
  const logs = Array.isArray(p.logs) ? p.logs : [];
  if (logs.length >= MAX_LOGS_PER_CHALLENGE) throw new LiftError("You've logged the most this lift allows. Delete an old log first.");
  const stored = {
    id: log.id,
    value: log.value,
    date: log.date,
    at: new Date().toISOString(),
    ...log.proof,
    lift: {
      entered: log.entered,
      bodyweightKg: log.bodyweightKg ?? null,
      ...(log.video ? { video: { path: log.video.path, seconds: log.video.seconds, reviewStatus: null } } : {}),
    },
  };
  const next = [...logs, stored];
  const { best, entries } = liftHistory(next);
  const updated = {
    ...p,
    logs: next,
    score: best,
    submittedAt: stored.at,
    completedAt: p.completedAt || stored.at,
  };
  await saveParticipant(updated);
  return { updated, entry: entries.find((e) => e.id === stored.id) || { ...stored, baseline: false, pr: false } };
}

// Deletes a log (under the lock). Returns { updated, log } (the removed log, with its video path).
export async function deleteLiftLog(challenge, userId, logId) {
  const p = await getParticipant(challenge.id, userId);
  if (!p) throw new LiftError("Join this lift first.");
  const logs = Array.isArray(p.logs) ? p.logs : [];
  const log = logs.find((l) => l.id === logId);
  if (!log) throw new LiftError("Log not found.", 404);
  if (log.lift?.video && openDisputeFor(await getLiftDisputes(), challenge.id, userId, logId)) {
    throw new LiftError("This PR video is being reviewed after a dispute. You can delete it once that's decided.");
  }
  const rest = logs.filter((l) => l.id !== logId);
  const { best } = liftHistory(rest);
  const updated = { ...p, logs: rest, score: best, completedAt: rest.length ? p.completedAt : null };
  await saveParticipant(updated);
  return { updated, log };
}

// --- review and disputes ----------------------------------------------------------------------

export async function getLiftDisputes() {
  return Object.values((await getRedis().hgetall(LIFT_DISPUTES_KEY)) || {});
}
const openDisputeFor = (disputes, challengeId, userId, logId) =>
  disputes.find((d) => d.status === "open" && d.challengeId === challengeId && d.userId === userId && d.logId === logId) || null;

// A PR log with a video that counts (not rejected, not deleted).
function findPrVideo(p, logId) {
  const { entries } = liftHistory(p?.logs || []);
  const entry = entries.find((e) => e.id === logId);
  if (!entry || !entry.lift?.video) return null;
  return entry;
}

// Every PR video an admin should look at: waiting for review (review on, its month not yet
// earned) or disputed. Newest first.
export async function getLiftReviewQueue() {
  const [participants, disputes] = await Promise.all([getAllParticipants(), getLiftDisputes()]);
  const items = [];
  const byUser = new Map();
  for (const p of participants) {
    const challenge = getChallenge(p.challengeId);
    if (!isLiftLog(challenge) || !Array.isArray(p.logs)) continue;
    if (!byUser.has(p.userId)) byUser.set(p.userId, []);
    byUser.get(p.userId).push({ challenge, logs: p.logs, p });
  }
  for (const [userId, records] of byUser) {
    const summary = liftSummary(records);
    for (const { challenge, logs, p } of records) {
      for (const e of liftHistory(logs).entries) {
        const video = e.lift?.video;
        if (!video) continue;
        const dispute = openDisputeFor(disputes, challenge.id, userId, e.id);
        const waiting = REVIEW_PR_VIDEOS && e.pr && !video.reviewStatus && !summary.months[monthOf(e.date)]?.earned;
        if (!dispute && !waiting) continue;
        items.push({
          challengeId: challenge.id,
          challengeTitle: challenge.title,
          userId,
          name: p.name,
          initials: p.initials,
          logId: e.id,
          kg: e.value,
          entered: e.lift.entered || null,
          bodyweightKg: e.lift.bodyweightKg ?? null,
          previousBest: e.previousBest,
          date: e.date,
          at: e.at,
          videoPath: video.expiredAt ? null : video.path,
          videoSeconds: video.seconds ?? null,
          reviewStatus: video.reviewStatus ?? null,
          proofCode: e.proofCode || null,
          proofCodeIssuedAt: e.proofCodeIssuedAt || null,
          duplicateMedia: e.duplicateMedia || null,
          dispute: dispute ? { id: dispute.id, reason: dispute.reason, createdAt: dispute.createdAt, requesterName: dispute.requesterName } : null,
        });
      }
    }
  }
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

// The admin's decision on a PR video: "approved" or "rejected". A rejected video's PR stops
// counting: its month's points are taken back unless another PR video still counts, plus the
// INVALID_PENALTY like every invalid result. An open dispute on it is decided with it: upheld when
// rejected (no cost to the member who filed it), dismissed when approved (they lose the stake).
export async function decideLiftVideo({ challengeId, userId, logId, decision, reviewedBy }) {
  if (decision !== "approved" && decision !== "rejected") throw new LiftError("Approve or reject.", 400);
  const challenge = getChallenge(challengeId);
  if (!isLiftLog(challenge)) throw new LiftError("Lift not found.", 404);
  const dispute = openDisputeFor(await getLiftDisputes(), challengeId, userId, logId);
  const outcome = await withUserLock(userId, async () => {
    const p = await getParticipant(challengeId, userId);
    const entry = findPrVideo(p, logId);
    if (!entry && !p?.logs?.some((l) => l.id === logId && l.lift?.video)) throw new LiftError("PR video not found.", 404);
    const reviewedAt = new Date().toISOString();
    const logs = p.logs.map((l) =>
      l.id === logId
        ? {
            ...l,
            lift: {
              ...l.lift,
              ...(decision === "rejected" ? { rejected: true } : {}),
              video: { ...l.lift.video, reviewStatus: decision, reviewedBy, reviewedAt },
            },
          }
        : l
    );
    const { best } = liftHistory(logs);
    await saveParticipant({ ...p, logs, score: best });
    if (decision === "rejected") await addPoints(userId, -INVALID_PENALTY, { reason: "invalid_result", challenge });
    const settled = await settleLiftMonths(userId);
    return { settled, log: p.logs.find((l) => l.id === logId) };
  });
  if (dispute) {
    const upheld = decision === "rejected";
    await getRedis().hset(LIFT_DISPUTES_KEY, {
      [dispute.id]: { ...dispute, status: "closed", outcome: upheld ? "upheld" : "rejected", decidedBy: reviewedBy, decidedAt: new Date().toISOString() },
    });
    if (!upheld) await addPoints(dispute.requesterId, -DISPUTE_STAKE_POINTS, { reason: "dispute_rejected", challenge });
    await notify(dispute.requesterId, {
      title: `Dispute ${upheld ? "upheld" : "rejected"}: ${challenge.title}`,
      body: upheld
        ? "After review, the PR video you disputed was rejected. You don't lose any points."
        : `After review, the PR video you disputed stands, so ${DISPUTE_STAKE_POINTS} points were taken from your total.`,
      action: { type: "open_challenge", challengeId },
    });
  }
  if (decision === "rejected") {
    const kg = outcome.log ? formatKg(outcome.log.value) : "";
    await notify(userId, {
      title: `PR video rejected: ${challenge.title}`,
      body: `Your ${kg} PR video didn't meet the rules (plates shown at the start, the full lift, your code at the end). The PR no longer counts${
        outcome.settled.takenBack.length ? ", the month's PR points were taken back," : ""
      } and you lost ${INVALID_PENALTY} point.`,
      action: { type: "open_challenge", challengeId },
    });
  }
  return { ok: true, paid: outcome.settled.paid, takenBack: outcome.settled.takenBack };
}

// A member disputes someone's PR video (seen on the Friends feed). The admin decides it in the PR
// video review; until then the video is kept and the month's points stay as they are.
export async function fileLiftDispute(requester, { challengeId, userId, logId, reason }) {
  const challenge = getChallenge(challengeId);
  if (!isLiftLog(challenge)) throw new LiftError("Lift not found.", 404);
  if (userId === requester.userId) throw new LiftError("You can't dispute your own PR.", 400);
  const text = typeof reason === "string" ? reason.trim().slice(0, MAX_REASON_LENGTH) : "";
  if (text.length < 5) throw new LiftError("Write a short reason.", 400);
  const p = await getParticipant(challengeId, userId);
  const entry = findPrVideo(p, logId);
  if (!entry || !entry.pr || entry.lift.rejected || entry.lift.video.expiredAt) throw new LiftError("That PR video can't be disputed.", 404);
  const disputes = await getLiftDisputes();
  if (openDisputeFor(disputes, challengeId, userId, logId)) throw new LiftError("That PR video is already under review.");
  if (disputes.some((d) => d.requesterId === requester.userId && d.challengeId === challengeId && d.userId === userId && d.logId === logId)) {
    throw new LiftError("You've already disputed this PR video.");
  }
  const mine = await getRedis().hget(PARTICIPANTS_KEY, participantKey(challengeId, requester.userId));
  const d = {
    id: randomUUID().slice(0, 12),
    challengeId,
    challengeTitle: challenge.title,
    userId,
    accusedName: p.name,
    logId,
    requesterId: requester.userId,
    requesterName: mine?.name || requester.name || "A member",
    reason: text,
    status: "open",
    createdAt: new Date().toISOString(),
  };
  await getRedis().hset(LIFT_DISPUTES_KEY, { [d.id]: d });
  await notify(userId, {
    title: `Your PR video is under review: ${challenge.title}`,
    body: "A member disputed your PR video. An admin will look at it and let you know.",
    action: { type: "open_challenge", challengeId },
  });
  return d;
}

// The PR video's storage path, for watching it: the owner always; anyone else while it's a PR video
// that counts (it's on the Friends feed). Null when there's none.
export async function liftVideoPath(viewerId, { challengeId, userId, logId }) {
  const p = await getParticipant(challengeId, userId);
  const log = p?.logs?.find((l) => l.id === logId);
  const video = log?.lift?.video;
  if (!video || video.expiredAt) return null;
  if (viewerId === userId) return video.path;
  const entry = findPrVideo(p, logId);
  return entry?.pr && !entry.lift.rejected ? video.path : null;
}

// --- video retention (videoRetentionStore.js) -------------------------------------------------

// Every lift log video still in storage, with what holds it back: [{ p, log, finalAt, held }].
// A video is final when it was reviewed, or when it was logged if it needs no review; it's held
// while it waits for the admin (review on, a PR in a month not yet earned) or is disputed.
export async function liftVideosForRetention() {
  const [participants, disputes] = await Promise.all([getAllParticipants(), getLiftDisputes()]);
  const out = [];
  const byUser = new Map();
  for (const p of participants) {
    if (!isLiftLog(getChallenge(p.challengeId)) || !Array.isArray(p.logs)) continue;
    if (!byUser.has(p.userId)) byUser.set(p.userId, []);
    byUser.get(p.userId).push({ challenge: getChallenge(p.challengeId), logs: p.logs, p });
  }
  for (const [userId, records] of byUser) {
    const summary = liftSummary(records);
    for (const { challenge, p } of records) {
      const entries = new Map(liftHistory(p.logs).entries.map((e) => [e.id, e]));
      for (const log of p.logs) {
        const video = log.lift?.video;
        if (!video?.path || video.expiredAt) continue;
        const e = entries.get(log.id);
        const waiting = REVIEW_PR_VIDEOS && e?.pr && !video.reviewStatus && !summary.months[monthOf(log.date)]?.earned;
        const disputed = Boolean(openDisputeFor(disputes, challenge.id, userId, log.id));
        out.push({ p, log, finalAt: Date.parse(video.reviewedAt || log.at), held: waiting ? "waiting for review" : disputed ? "open dispute" : null });
      }
    }
  }
  return out;
}

// Saves a change to one log's video (under the lock), if it's still the same video.
export async function updateLiftVideo(challengeId, userId, logId, path, patch) {
  const p = await getParticipant(challengeId, userId);
  const log = p?.logs?.find((l) => l.id === logId);
  if (!log?.lift?.video || log.lift.video.path !== path || log.lift.video.expiredAt) return false;
  if (patch.noticeAt && log.lift.video.noticeAt) return false;
  const logs = p.logs.map((l) => (l.id === logId ? { ...l, lift: { ...l.lift, video: { ...l.lift.video, ...patch } } } : l));
  await saveParticipant({ ...p, logs });
  return true;
}
