// Server-only. Logging runs toward a running mileage goal (app/lib/runningGoals.js). Imported only
// from app/api/** route handlers.
//
// A participant record for a running goal is a normal challenge participant (challengeStore.js)
// plus `runs: [{ id, miles, date, verification, detectedValue, at }]` and `completedAt`. `date` is
// the day the run happened (YYYY-MM-DD, Central); `at` is when it was logged. Its `score` is
// the total of its runs, so the leaderboard, placement bonuses, flags and invalid-result penalties
// all work exactly as for every other challenge.
//
// Points: the first run logged earns SUBMIT_POINTS (the "first submission" point). Later runs,
// and deleting runs, never change points. Reaching the goal sets `completedAt` (the completion
// badge) and notifies the member; deleting runs below the goal clears it again.
//
// One run counts toward every running challenge the member has joined that is open and whose
// window includes the run's day (e.g. this week's and this month's): logRunEverywhere saves it to
// each with the same run id, and deleteRunEverywhere removes it from each.
//
// Call these under the member's lock (withUserLock): they read and rewrite the record.
import { randomUUID } from "node:crypto";
import { getRedis, RESULT_PHOTOS_KEY } from "@/app/lib/kv";
import {
  addPoints,
  getPointsTotal,
  getParticipant,
  notify,
  participantKey,
  runPhotoKey,
  saveParticipant,
  SUBMIT_POINTS,
} from "@/app/lib/server/challengeStore";
import { currentRunningGoalChallenges, isValidRunDate, MAX_RUNS_PER_CHALLENGE, roundMiles } from "@/app/lib/runningGoals";
import { isChallengeOpen } from "@/app/lib/challengeDates";

export class RunError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

const totalOf = (runs) => roundMiles(runs.reduce((sum, r) => sum + r.miles, 0));

// Saves the record with its score/completion recomputed from `runs`, keeps the "latest run" photo
// copy in step, and announces a newly reached goal. Returns the saved record.
async function settle(challenge, p, runs) {
  const redis = getRedis();
  const score = runs.length ? totalOf(runs) : null;
  const reached = score != null && score >= challenge.goalMiles;
  const newlyReached = reached && !p.completedAt;
  const latest = [...runs].sort((a, b) => b.at.localeCompare(a.at))[0] || null;

  const updated = {
    ...p,
    runs,
    score,
    // Leaderboard ties go to whoever got there first: the time of their latest run.
    submittedAt: latest?.at ?? null,
    verification: runs.some((r) => r.verification !== "confirmed") ? "needs_review" : runs.length ? "confirmed" : null,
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
      body: `You ran ${score} miles and earned the ${challenge.goalMiles}-mile completion badge.`,
    });
  }
  return { updated, newlyReached };
}

// Adds one run. Returns { participant, earned, total, newlyReached }.
export async function logRun(challenge, userId, { runId, miles, date, photoUrl, verification, detectedValue }) {
  const p = await getParticipant(challenge.id, userId);
  if (!p) throw new RunError("Join this challenge first");
  if (p.disqualified) throw new RunError("Your result for this challenge was removed after review.");
  const runs = Array.isArray(p.runs) ? p.runs : [];
  if (runs.length >= MAX_RUNS_PER_CHALLENGE) throw new RunError("You've logged the most runs this challenge allows.");

  const run = { id: runId || newRunId(), miles: roundMiles(miles), date, verification, detectedValue, at: new Date().toISOString() };
  await getRedis().hset(RESULT_PHOTOS_KEY, { [runPhotoKey(challenge.id, userId, run.id)]: photoUrl });

  const firstRun = !p.points?.submit;
  const withPoints = firstRun ? { ...p, points: { ...p.points, submit: SUBMIT_POINTS } } : p;
  const { updated, newlyReached } = await settle(challenge, withPoints, [...runs, run]);

  const total = firstRun
    ? (await addPoints(userId, SUBMIT_POINTS, { reason: "submitted_result", challenge })).total
    : await getPointsTotal(userId);
  return { participant: updated, earned: firstRun ? SUBMIT_POINTS : 0, total, newlyReached };
}

const newRunId = () => randomUUID().slice(0, 8);

// The member's running challenges a run on `date` can count toward now: `primary` (the one they
// logged it from) first, then every other one they've joined that is open, whose window includes
// that day, and that `canUse` allows (e.g. the category has launched).
async function joinedTargets(primary, userId, date, canUse) {
  const others = currentRunningGoalChallenges().filter(
    (c) => c.id !== primary.id && canUse(c) && isChallengeOpen(c) && isValidRunDate(c, date)
  );
  const found = await Promise.all(others.map((c) => getParticipant(c.id, userId).then((p) => (p && !p.disqualified ? c : null))));
  return [primary, ...found.filter(Boolean)];
}

// Logs one run toward `challenge` and every other running challenge it counts toward (above).
// Returns { results: [{ challenge, participant, earned, newlyReached }], total }.
export async function logRunEverywhere(challenge, userId, input, canUse = () => true) {
  const targets = await joinedTargets(challenge, userId, input.date, canUse);
  const runId = newRunId();
  const results = [];
  let total = null;
  for (const target of targets) {
    try {
      const r = await logRun(target, userId, { ...input, runId });
      results.push({ challenge: target, participant: r.participant, earned: r.earned, newlyReached: r.newlyReached });
      total = r.total;
    } catch (err) {
      // The one they logged from must work; the others are a bonus (e.g. one at its run limit).
      if (target === challenge) throw err;
      if (!(err instanceof RunError)) throw err;
    }
  }
  return { results, total };
}

// Removes a run from every open running challenge of the member's that has it. Returns
// { participants: [record], total }.
export async function deleteRunEverywhere(challenge, userId, runId, canUse = () => true) {
  const others = currentRunningGoalChallenges().filter((c) => c.id !== challenge.id && canUse(c) && isChallengeOpen(c));
  const participants = [];
  const { participant, total } = await deleteRun(challenge, userId, runId);
  participants.push(participant);
  for (const c of others) {
    const p = await getParticipant(c.id, userId);
    if (!p || p.disqualified || !(p.runs || []).some((r) => r.id === runId)) continue;
    participants.push((await deleteRun(c, userId, runId)).participant);
  }
  return { participants, total };
}

// Removes one of the member's own runs (e.g. a typo). Points don't change.
export async function deleteRun(challenge, userId, runId) {
  const p = await getParticipant(challenge.id, userId);
  if (!p) throw new RunError("Join this challenge first");
  if (p.disqualified) throw new RunError("Your result for this challenge was removed after review.");
  const runs = Array.isArray(p.runs) ? p.runs : [];
  if (!runs.some((r) => r.id === runId)) throw new RunError("Run not found.", 404);

  await getRedis().hdel(RESULT_PHOTOS_KEY, runPhotoKey(challenge.id, userId, runId));
  const { updated } = await settle(challenge, p, runs.filter((r) => r.id !== runId));
  return { participant: updated, total: await getPointsTotal(userId) };
}
