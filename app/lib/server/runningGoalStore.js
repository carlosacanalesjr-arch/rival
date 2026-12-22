// Server-only. Logging runs toward a running mileage goal (app/lib/runningGoals.js). Imported only
// from app/api/** route handlers.
//
// A participant record for a running goal is a normal challenge participant (challengeStore.js)
// plus `runs: [{ id, miles, date, verification, detectedValue, at }]` and `completedAt`. `date` is
// the day the run happened (YYYY-MM-DD, Central); `at` is when it was logged. Its `score` is
// the total of its runs, so the leaderboard, placement bonuses, flags and invalid-result penalties
// all work exactly as for every other challenge.
//
// Points: under the finish rule (challengePoints.js) nothing is paid until the goal is reached;
// then the pending FINISH_POINTS are paid (syncFinishPoints), and deleting runs below the goal
// while it's open takes them back. Older records: the first run earns SUBMIT_POINTS straight away,
// and later runs never change points. Reaching the goal sets `completedAt` (the completion badge)
// and notifies the member; deleting runs below the goal clears it again.
//
// One log counts toward every open goal challenge of the same sport the member has joined (logRunToJoined): the run is
// copied into each of those records with the same id (and its own copy of the photo, so leaving or
// being removed from one challenge never touches another), and deleteRunEverywhere removes it from
// all of them again.
//
// Call these under the member's lock (withUserLock): they read and rewrite the record.
import { randomUUID } from "node:crypto";
import { getRedis, RESULT_PHOTOS_KEY, PARTICIPANTS_KEY } from "@/app/lib/kv";
import {
  addPoints,
  getPointsTotal,
  getParticipant,
  notify,
  participantKey,
  runPhotoKey,
  saveParticipant,
  SUBMIT_POINTS,
  syncFinishPoints,
  usesFinishRule,
  earnsNoPoints,
  FINISH_POINTS,
} from "@/app/lib/server/challengeStore";
import {
  currentRunningGoalChallenges,
  isValidRunDate,
  MAX_RUNS_PER_CHALLENGE,
  formatAmount,
  roundAmount,
} from "@/app/lib/runningGoals";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { canOpenChallenge } from "@/app/lib/challengeCategories";

export class RunError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

// `miles` on a run is the amount in the challenge's unit (miles, meters or calories).
const totalOf = (challenge, runs) => roundAmount(challenge.sport, runs.reduce((sum, r) => sum + r.miles, 0));

// Saves the record with its score/completion recomputed from `runs`, keeps the "latest run" photo
// copy in step, and announces a newly reached goal. Returns the saved record.
async function settle(challenge, p, runs) {
  const redis = getRedis();
  const score = runs.length ? totalOf(challenge, runs) : null;
  const reached = score != null && score >= challenge.goalAmount;
  const newlyReached = reached && !p.completedAt;
  const latest = [...runs].sort((a, b) => b.at.localeCompare(a.at))[0] || null;

  const updated = {
    ...p,
    runs,
    score,
    // Leaderboard ties go to whoever got there first: the time of their latest run.
    submittedAt: latest?.at ?? null,
    // "none": a custom challenge that needs no proof (Admin > Challenges).
    verification: runs.some((r) => r.verification !== "confirmed" && r.verification !== "none")
      ? "needs_review"
      : !runs.length
        ? null
        : runs.every((r) => r.verification === "none")
          ? "none"
          : "confirmed",
    completedAt: reached ? p.completedAt || new Date().toISOString() : null,
  };
  await saveParticipant(updated);

  const mainKey = participantKey(challenge.id, p.userId);
  if (latest) {
    const photo = await redis.hget(RESULT_PHOTOS_KEY, runPhotoKey(challenge.id, p.userId, latest.id));
    if (photo) await redis.hset(RESULT_PHOTOS_KEY, { [mainKey]: photo });
  } else {
    await redis.hdel(RESULT_PHOTOS_KEY, mainKey);
  }

  if (newlyReached) {
    await notify(p.userId, {
      title: `Goal reached: ${challenge.title}`,
      body: `You logged ${formatAmount(challenge.sport, score)} and earned the ${challenge.prize}.${
        usesFinishRule(p) ? ` Your ${FINISH_POINTS} pending points are now earned.` : ""
      }`,
    });
  }
  return { updated, newlyReached };
}

const newRunId = () => randomUUID().slice(0, 8);

// Adds one run. Returns { participant, earned, total, newlyReached }.
// `proof`: the anti-cheating fields kept on the run (proofKind, proofCode, proofCodeIssuedAt,
// mediaKeys, duplicateMedia; app/lib/challengeProof.js). `division`: the member's leaderboard
// division right now (display only), saved on the record when given.
export async function logRun(challenge, userId, { id, miles, date, photoUrl, verification, detectedValue, proof = {}, division }) {
  const found = await getParticipant(challenge.id, userId);
  const p = found && division !== undefined ? { ...found, division } : found;
  if (!p) throw new RunError("Join this challenge first");
  if (p.disqualified) throw new RunError("Your result for this challenge was removed after review.");
  const runs = Array.isArray(p.runs) ? p.runs : [];
  if (runs.length >= MAX_RUNS_PER_CHALLENGE) throw new RunError("You've logged the most runs this challenge allows.");

  const run = { id: id || newRunId(), miles: roundAmount(challenge.sport, miles), date, verification, detectedValue, ...proof, at: new Date().toISOString() };
  // No photo when the challenge needs no proof (custom challenges, Admin > Challenges).
  if (photoUrl) await getRedis().hset(RESULT_PHOTOS_KEY, { [runPhotoKey(challenge.id, userId, run.id)]: photoUrl });

  // Points off for this challenge: just the run.
  if (earnsNoPoints(p)) {
    const { updated, newlyReached } = await settle(challenge, p, [...runs, run]);
    return { participant: updated, earned: 0, total: await getPointsTotal(userId), newlyReached };
  }

  if (usesFinishRule(p)) {
    const { updated, newlyReached } = await settle(challenge, p, [...runs, run]);
    const finish = await syncFinishPoints(challenge, updated);
    return {
      participant: finish.participant,
      earned: Math.max(0, finish.delta),
      total: finish.total ?? (await getPointsTotal(userId)),
      newlyReached,
    };
  }

  const firstRun = !p.points?.submit;
  const withPoints = firstRun ? { ...p, points: { ...p.points, submit: SUBMIT_POINTS } } : p;
  const { updated, newlyReached } = await settle(challenge, withPoints, [...runs, run]);

  const total = firstRun
    ? (await addPoints(userId, SUBMIT_POINTS, { reason: "submitted_result", challenge })).total
    : await getPointsTotal(userId);
  return { participant: updated, earned: firstRun ? SUBMIT_POINTS : 0, total, newlyReached };
}

// Removes one of the member's own runs (e.g. a typo). Points don't change, except under the finish
// rule when it drops the total below the goal.
// Returns { participant, total, run } (`run`: the deleted one).
export async function deleteRun(challenge, userId, runId) {
  const p = await getParticipant(challenge.id, userId);
  if (!p) throw new RunError("Join this challenge first");
  if (p.disqualified) throw new RunError("Your result for this challenge was removed after review.");
  const runs = Array.isArray(p.runs) ? p.runs : [];
  const deleted = runs.find((r) => r.id === runId);
  if (!deleted) throw new RunError("Run not found.", 404);

  await getRedis().hdel(RESULT_PHOTOS_KEY, runPhotoKey(challenge.id, userId, runId));
  const { updated } = await settle(challenge, p, runs.filter((r) => r.id !== runId));
  // Finish rule: dropping below the goal takes the finish points back to pending.
  const { participant } = await syncFinishPoints(challenge, updated);
  return { participant, total: await getPointsTotal(userId), run: deleted };
}

// The member's other running goals a run dated `date` can count toward right now: open, in a
// category they can use, the day inside the window, joined and not removed after review.
// Returns [{ challenge, participant }].
async function otherJoinedGoals(challenge, userId, date, isAdmin) {
  // Custom goal challenges keep their sessions to themselves.
  if (challenge.custom) return [];
  return joinedGoals(challenge.sport || "run", userId, date, isAdmin, challenge.id);
}

async function joinedGoals(sport, userId, date, isAdmin, exceptId = null) {
  const candidates = currentRunningGoalChallenges(Date.now(), [sport]).filter(
    (c) => c.id !== exceptId && isChallengeOpen(c) && canOpenChallenge(c, isAdmin) && isValidRunDate(c, date)
  );
  if (candidates.length === 0) return [];
  const records = await getRedis().hmget(PARTICIPANTS_KEY, ...candidates.map((c) => participantKey(c.id, userId)));
  return candidates
    .map((c) => ({ challenge: c, participant: records?.[participantKey(c.id, userId)] || null }))
    .filter(({ participant }) => participant && !participant.disqualified);
}

// A run logged on "1 Mile a Day – 100 Days" (app/lib/hundredDays.js, countsTowardRunningGoals):
// it also counts toward every open running mileage goal the member has joined whose window includes
// its day, with the same id (so deleting it takes it off them too). Its photo is optional there, so
// these copies are saved as "needs review". One that can't take it is skipped.
// Returns { results: [{ challenge, participant, earned, newlyReached }], total }.
export async function logRunToRunningGoals(userId, run, { isAdmin = false } = {}) {
  const results = [];
  for (const other of await joinedGoals("run", userId, run.date, isAdmin)) {
    if ((other.participant.runs?.length || 0) >= MAX_RUNS_PER_CHALLENGE) continue;
    if (other.participant.runs?.some((r) => r.id === run.id)) continue;
    try {
      results.push({ challenge: other.challenge, ...(await logRun(other.challenge, userId, run)) });
    } catch (err) {
      if (!(err instanceof RunError)) throw err;
    }
  }
  return { results, total: await getPointsTotal(userId) };
}

// Takes such a run off every open running goal it was copied to. Returns [record].
export async function deleteRunFromRunningGoals(userId, runId, { isAdmin = false } = {}) {
  const candidates = currentRunningGoalChallenges(Date.now(), ["run"]).filter((c) => isChallengeOpen(c) && canOpenChallenge(c, isAdmin));
  if (!candidates.length) return [];
  const records = await getRedis().hmget(PARTICIPANTS_KEY, ...candidates.map((c) => participantKey(c.id, userId)));
  const changed = [];
  for (const c of candidates) {
    const p = records?.[participantKey(c.id, userId)];
    if (!p || p.disqualified || !p.runs?.some((r) => r.id === runId)) continue;
    changed.push((await deleteRun(c, userId, runId)).participant);
  }
  return changed;
}

// Logs one run to `challenge` and to every other open running goal the member has joined whose
// window includes the run's day. Errors on `challenge` itself (not joined, removed, too many runs)
// stop everything; another challenge that can't take the run is skipped.
// Returns { results: [{ challenge, participant, earned, newlyReached }], total, earned }.
export async function logRunToJoined(challenge, userId, run, { isAdmin = false } = {}) {
  const id = run.id || newRunId();
  const first = await logRun(challenge, userId, { ...run, id });
  const results = [{ challenge, ...first }];
  for (const other of await otherJoinedGoals(challenge, userId, run.date, isAdmin)) {
    if ((other.participant.runs?.length || 0) >= MAX_RUNS_PER_CHALLENGE) continue;
    try {
      results.push({ challenge: other.challenge, ...(await logRun(other.challenge, userId, { ...run, id })) });
    } catch (err) {
      if (!(err instanceof RunError)) throw err;
    }
  }
  return {
    results,
    total: await getPointsTotal(userId),
    earned: results.reduce((sum, r) => sum + r.earned, 0),
  };
}

// Deletes a run from `challenge` and from every other open running goal it was counted toward
// (the same run id). Returns { participants: [record], total }.
export async function deleteRunEverywhere(challenge, userId, runId, { isAdmin = false } = {}) {
  const { participant, run } = await deleteRun(challenge, userId, runId);
  const participants = [participant];
  const candidates = challenge.custom
    ? []
    : currentRunningGoalChallenges(Date.now(), [challenge.sport || "run"]).filter(
        (c) => c.id !== challenge.id && isChallengeOpen(c) && canOpenChallenge(c, isAdmin)
      );
  if (candidates.length) {
    const records = await getRedis().hmget(PARTICIPANTS_KEY, ...candidates.map((c) => participantKey(c.id, userId)));
    for (const c of candidates) {
      const p = records?.[participantKey(c.id, userId)];
      if (!p || p.disqualified || !p.runs?.some((r) => r.id === runId)) continue;
      participants.push((await deleteRun(c, userId, runId)).participant);
    }
  }
  return { participants, total: await getPointsTotal(userId), run };
}
