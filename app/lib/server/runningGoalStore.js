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
import { MAX_RUNS_PER_CHALLENGE, roundMiles } from "@/app/lib/runningGoals";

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
export async function logRun(challenge, userId, { miles, date, photoUrl, verification, detectedValue }) {
  const p = await getParticipant(challenge.id, userId);
  if (!p) throw new RunError("Join this challenge first");
  if (p.disqualified) throw new RunError("Your result for this challenge was removed after review.");
  const runs = Array.isArray(p.runs) ? p.runs : [];
  if (runs.length >= MAX_RUNS_PER_CHALLENGE) throw new RunError("You've logged the most runs this challenge allows.");

  const run = { id: randomUUID().slice(0, 8), miles: roundMiles(miles), date, verification, detectedValue, at: new Date().toISOString() };
  await getRedis().hset(RESULT_PHOTOS_KEY, { [runPhotoKey(challenge.id, userId, run.id)]: photoUrl });

  const firstRun = !p.points?.submit;
  const withPoints = firstRun ? { ...p, points: { ...p.points, submit: SUBMIT_POINTS } } : p;
  const { updated, newlyReached } = await settle(challenge, withPoints, [...runs, run]);

  const total = firstRun
    ? (await addPoints(userId, SUBMIT_POINTS, { reason: "submitted_result", challenge })).total
    : await getPointsTotal(userId);
  return { participant: updated, earned: firstRun ? SUBMIT_POINTS : 0, total, newlyReached };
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
