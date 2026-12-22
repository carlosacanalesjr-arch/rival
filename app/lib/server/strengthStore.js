// Server-only. Strength challenges (app/lib/strengthChallenges.js): training logs, competitive
// video results, and the admin review of the top 3. Imported only from app/api/** route handlers.
//
// Training: a participant record plus `logs: [{ id, value, date, at }]` and `completedAt`. `value`
// is reps, or seconds for a timed challenge; `date` is the day it was done (YYYY-MM-DD, Central).
// The photo for each log is stored like a run's (runPhotoKey). No points, ever. Reaching the
// target sets `completedAt` (the completion badge) and notifies the member; deleting logs below it
// clears it again.
//
// Competitive: a normal participant record with `score`, plus `videoPath` (the file in the
// challenge-videos bucket), `videoSeconds` (as the member's device measured it) and `reviewStatus`
// (null until an admin approves; a new submission resets it). Placement bonuses need "approved"
// (earnsPlacementBonus in challengeStore.js).
//
// Call the log functions under the member's lock (withUserLock): they read and rewrite the record.
import { formatChallengeScore } from "@/app/lib/customChallenges";
import { competitionDivisionLabel } from "@/app/lib/competitionDivisions";
import { randomUUID } from "node:crypto";
import { getRedis, RESULT_PHOTOS_KEY, CHALLENGE_FLAGS_KEY, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import {
  getParticipant,
  saveParticipant,
  notify,
  runPhotoKey,
  getAllParticipants,
  getRemovedSeedKeys,
  buildLeaderboard,
  isFinalized,
  recomputePlacements,
  invalidateRealResult,
  realEntryId,
  getChallenge,
  photoPath,
} from "@/app/lib/server/challengeStore";
import { withLock, withUserLock } from "@/app/lib/server/locks";
import { resultKey } from "@/app/lib/challengeFlagReasons";
import {
  MAX_LOGS_PER_CHALLENGE,
  MAX_VIDEO_BYTES,
  VIDEO_BUCKET,
  VIDEO_TYPES,
  formatLogValue,
  reviewsTopResults,
  trainingProgress,
} from "@/app/lib/strengthChallenges";
import {
  BACKFILL_DAYS,
  FINISH_LINE,
  KEEP_LOG_DAYS,
  MAX_LOGS_PER_DAY,
  TOTAL_DAYS,
  addDays,
  centralToday,
  dayTotalsFrom,
  isHundredDays,
  DAILY_CHALLENGES,
  maxSetFor,
  roundAmount,
} from "@/app/lib/hundredDays";

export class StrengthError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

// --- training logs ----------------------------------------------------------------------------

async function settleLogs(challenge, p, logs, extra = {}) {
  const record = { ...p, ...extra };
  const progress = trainingProgress(challenge, logs, record);
  const newlyCompleted = progress.completed && !p.completedAt;
  const latest = [...logs].sort((a, b) => b.at.localeCompare(a.at))[0] || null;
  // The 100-day challenge (app/lib/hundredDays.js): milestone badges, each announced once.
  const hundred = progress.hundred;
  const announced = new Set(p.milestonesNotified || []);
  // Personal hold tests: milestones in seconds (testCatalog.js).
  const reached = hundred ? hundred.milestones : progress.milestones || null;
  const newMilestones = hundred ? hundred.milestones.filter((m) => m < TOTAL_DAYS && !announced.has(m)) : (reached || []).filter((m) => !announced.has(m));
  const updated = {
    ...record,
    logs,
    // Only used to skip the daily "log your first set" reminder; there's no leaderboard.
    score: logs.length || hundred ? progress.score : null,
    submittedAt: latest?.at ?? p.submittedAt ?? null,
    completedAt: progress.completed ? p.completedAt || new Date().toISOString() : null,
    ...(reached ? { milestonesNotified: [...new Set([...announced, ...reached])].sort((a, b) => a - b) } : {}),
  };
  await saveParticipant(updated);
  if (newlyCompleted) {
    await notify(p.userId, {
      title: hundred ? "Day 100. You did it." : `Challenge complete: ${challenge.title}`,
      body: hundred ? `${FINISH_LINE} Your 100 Days badge is on your profile.` : "You earned the completion badge. It's on your profile.",
      action: { type: "open_challenge", challengeId: challenge.id },
    });
  }
  for (const m of newMilestones) {
    await notify(p.userId, {
      title: hundred ? `Day ${m} badge: ${challenge.title}` : `${formatLogValue(challenge, m)} badge: ${challenge.title}`,
      body: hundred ? `${m} days in a row. Keep showing up.` : "A new best. The badge is on your profile.",
      action: { type: "open_challenge", challengeId: challenge.id },
    });
  }
  return { updated, newlyCompleted, newMilestones };
}

// `proof`: the anti-cheating fields kept on the log (app/lib/challengeProof.js). `division`: the
// member's leaderboard division right now, saved on the record when given. The 100-day daily
// challenges keep KEEP_LOG_DAYS days of logs and fold older ones into daily totals.
export async function addTrainingLog(challenge, userId, { id, value, date, photoUrl, proof = {}, division }) {
  const found = await getParticipant(challenge.id, userId);
  const p = found && division !== undefined ? { ...found, division } : found;
  if (!p) throw new StrengthError("Join this challenge first");
  if (p.disqualified) throw new StrengthError("Your result for this challenge was removed after review.");
  let logs = Array.isArray(p.logs) ? p.logs : [];
  let extra = {};
  if (isHundredDays(challenge)) {
    if (!p.rollingStart) throw new StrengthError("Join this challenge first");
    if (date < p.rollingStart) throw new StrengthError("That's before your 100 days started.", 400);
    if (logs.filter((l) => l.date === date).length >= MAX_LOGS_PER_DAY) throw new StrengthError("That's the most sets you can log in one day.");
    // Days older than KEEP_LOG_DAYS become totals.
    const cutoff = addDays(centralToday(), -KEEP_LOG_DAYS);
    const old = logs.filter((l) => l.date < cutoff);
    if (old.length) {
      logs = logs.filter((l) => l.date >= cutoff);
      extra = { dayTotals: dayTotalsFrom(old, p.dayTotals || {}) };
    }
  } else if (logs.length >= MAX_LOGS_PER_CHALLENGE) {
    throw new StrengthError("You've logged the most this challenge allows.");
  }

  const log = {
    id: id || randomUUID().slice(0, 8),
    value,
    date,
    ...proof,
    at: new Date().toISOString(),
  };
  if (photoUrl) await getRedis().hset(RESULT_PHOTOS_KEY, { [runPhotoKey(challenge.id, userId, log.id)]: photoUrl });
  return settleLogs(challenge, p, [...logs, log], extra);
}

export async function deleteTrainingLog(challenge, userId, logId) {
  const p = await getParticipant(challenge.id, userId);
  if (!p) throw new StrengthError("Join this challenge first");
  const logs = Array.isArray(p.logs) ? p.logs : [];
  const deleted = logs.find((l) => l.id === logId);
  if (!deleted) throw new StrengthError("Log not found.", 404);
  // The 100-day challenge: only sets from the days that can still be logged (today, yesterday).
  if (isHundredDays(challenge) && deleted.date < addDays(centralToday(), -BACKFILL_DAYS)) {
    throw new StrengthError("Sets from earlier days can't be changed.");
  }
  await getRedis().hdel(RESULT_PHOTOS_KEY, runPhotoKey(challenge.id, userId, logId));
  return { ...(await settleLogs(challenge, p, logs.filter((l) => l.id !== logId))), log: deleted };
}

// --- runs that count toward the mile a day ---------------------------------------------------
// A run logged on a running mileage challenge also counts toward "1 Mile a Day – 100 Days"
// (app/lib/hundredDays.js, countsTowardRunningGoals) when the member is in it: a log with the
// run's id, for a day that can still be logged there (today or yesterday, not before their start).
// Returns the changed records. Call under the member's lock.
const runDailyChallenges = () => DAILY_CHALLENGES.filter((d) => d.countsTowardRunningGoals).map((d) => getChallenge(d.id)).filter(Boolean);

export async function mirrorRunToDaily(userId, { id, miles, date }) {
  const changed = [];
  const today = centralToday();
  if (date > today || date < addDays(today, -BACKFILL_DAYS)) return changed;
  for (const challenge of runDailyChallenges()) {
    const p = await getParticipant(challenge.id, userId);
    if (!p || p.disqualified || p.completedAt || !p.rollingStart || date < p.rollingStart) continue;
    if ((p.logs || []).some((l) => l.id === id)) continue;
    try {
      const value = roundAmount(challenge, Math.min(miles, maxSetFor(challenge)));
      const { updated } = await addTrainingLog(challenge, userId, { id, value, date, proof: { fromRun: true } });
      changed.push(updated);
    } catch (err) {
      if (!(err instanceof StrengthError)) throw err;
    }
  }
  return changed;
}

export async function unmirrorRunFromDaily(userId, runId) {
  const changed = [];
  for (const challenge of runDailyChallenges()) {
    const p = await getParticipant(challenge.id, userId);
    if (!p || !(p.logs || []).some((l) => l.id === runId)) continue;
    try {
      changed.push((await deleteTrainingLog(challenge, userId, runId)).updated);
    } catch (err) {
      // An earlier day's log stays (those days are settled).
      if (!(err instanceof StrengthError)) throw err;
    }
  }
  return changed;
}

// --- competitive videos -----------------------------------------------------------------------

// `<user id>/<challenge id>/<random>.<ext>`: the member's own folder, this challenge.
export function isOwnVideoPath(path, userId, challengeId) {
  if (typeof path !== "string") return false;
  const exts = Object.values(VIDEO_TYPES).join("|");
  const prefix = `${userId}/${challengeId}/`;
  return path.startsWith(prefix) && new RegExp(`^[A-Za-z0-9-]{8,64}\\.(${exts})$`).test(path.slice(prefix.length));
}

// Storage errors that mean the challenge-videos bucket doesn't exist yet (migration not run).
export const isMissingBucketError = (error) =>
  /bucket not found/i.test(error?.message || "") || String(error?.statusCode) === "404";

// Checks the uploaded file is there and within the size limit, reading Storage as the member.
// Returns null when it's fine, or { error, status }.
export async function checkUploadedVideo(supabase, path) {
  const slash = path.lastIndexOf("/");
  const folder = path.slice(0, slash);
  const name = path.slice(slash + 1);
  const { data, error } = await supabase.storage.from(VIDEO_BUCKET).list(folder, { search: name, limit: 10 });
  if (error) {
    if (isMissingBucketError(error)) return { error: "Video uploads aren't set up yet. Try again later.", status: 503 };
    console.error("Couldn't check an uploaded challenge video", error);
    return { error: "Couldn't check your video. Try again.", status: 502 };
  }
  const file = (data || []).find((f) => f.name === name);
  if (!file) return { error: "Your video didn't finish uploading. Try again.", status: 400 };
  const size = Number(file.metadata?.size);
  if (Number.isFinite(size) && size > MAX_VIDEO_BYTES) return { error: "That video is too large.", status: 413 };
  return null;
}

// Signed links to videos, made as the caller (any signed-in member can watch challenge videos).
// Best effort: a link that can't be made is just missing.
export async function signVideoUrls(supabase, paths, seconds = 60 * 60) {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return new Map();
  try {
    const { data, error } = await supabase.storage.from(VIDEO_BUCKET).createSignedUrls(unique, seconds);
    if (error) throw error;
    return new Map((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
  } catch (err) {
    if (!isMissingBucketError(err)) console.error("Couldn't sign challenge video links", err);
    return new Map();
  }
}

// --- admin review of the top 3 ----------------------------------------------------------------

export const REVIEW_TOP_N = 3;

// For every competitive Strength challenge (and HYROX machine test): its current top 3 real
// results (overall, or per division with DIVISION_AWARDS on) and their review state.
export async function getReviewQueue() {
  const [participants, removed] = await Promise.all([getAllParticipants(), getRemovedSeedKeys()]);
  const items = [];
  // Competitive challenges run monthly (ids made from the month), so find them from who joined.
  const ids = [...new Set(participants.map((p) => p.challengeId))];
  // Custom video challenges are reviewed here too when their top-3 review is on (Admin > Challenges).
  const competitive = ids.map(getChallenge).filter((c) => c && reviewsTopResults(c) && (!c.custom || c.reviewTop3));
  competitive.sort((a, b) => b.startDay.localeCompare(a.startDay) || a.title.localeCompare(b.title));
  for (const challenge of competitive) {
    const mine = participants.filter((p) => p.challengeId === challenge.id);
    if (mine.length === 0) continue;
    const board = buildLeaderboard(challenge, mine, removed);
    const finalized = await isFinalized(challenge.id);
    // The ones that would earn placement points: the top 3 overall (or per division with
    // DIVISION_AWARDS on, leaderboardDivisions.js).
    for (const entry of board.filter((e) => e.userId && !e.noResult && e.awardRank != null && e.awardRank <= REVIEW_TOP_N)) {
      const p = mine.find((x) => x.userId === entry.userId);
      items.push({
        challengeId: challenge.id,
        challengeTitle: challenge.title,
        endDate: challenge.endDate,
        finalized,
        userId: entry.userId,
        name: p.name,
        initials: p.initials,
        rank: entry.awardRank,
        overallRank: entry.rank,
        score: p.score,
        unit: challenge.custom || challenge.hyroxTest || challenge.dekaTest || challenge.wallBallTest || challenge.maxRepTest || challenge.catalogTest ? challenge.unit : "push-ups",
        // How the score reads (Sinclair, a time…), and a lift's weight and bodyweight.
        scoreText: formatChallengeScore(challenge, p.score),
        lift: p.liftKg ? { liftKg: p.liftKg, bodyweightKg: p.bodyweightKg, sex: p.liftSex } : null,
        photoOnly: Boolean(challenge.photoTimeTrial),
        scoreFormat: challenge.scoreFormat || null,
        submittedAt: p.submittedAt,
        videoPath: p.videoExpiredAt ? null : p.videoPath || null,
        videoExpired: Boolean(p.videoExpiredAt),
        videoSeconds: p.videoSeconds ?? null,
        reviewStatus: p.reviewStatus ?? null,
        reviewedBy: p.reviewedBy ?? null,
        // HYROX machine tests: the photo of the monitor, the one-time code that should be in the
        // video, the division the rank is in, and any duplicate photo/video found.
        photoUrl: p.photoProof ? photoPath(challenge.id, p.userId) : null,
        proofCode: p.proofCode || null,
        proofCodeIssuedAt: p.proofCodeIssuedAt || null,
        division: p.division ? { sex: p.division.sex, ageGroup: p.division.ageGroup ?? null } : null,
        // Open / Pro (HYROX Wall Balls): with per-division places, `rank` is the place in it.
        competitionDivision: p.competitionDivision || null,
        competitionDivisionLabel: competitionDivisionLabel(challenge, p.competitionDivision),
        perCompetitionDivision: Boolean(challenge.competitionDivisions && challenge.awardsByCompetitionDivision),
        proofKind: p.proofKind || null,
        duplicateMedia: p.duplicateMedia || null,
      });
    }
  }
  return items;
}

// Approve: placement bonus can be paid. If the challenge already ended, pay it now.
export async function approveResult(challenge, userId, { reviewedBy }) {
  const outcome = await withUserLock(userId, async () => {
    const p = await getParticipant(challenge.id, userId);
    if (!p || p.score == null) throw new StrengthError("Result not found.", 404);
    if (p.disqualified) throw new StrengthError("This result was already rejected.");
    if (p.reviewStatus === "approved") return { already: true };
    await saveParticipant({ ...p, reviewStatus: "approved", reviewedBy, reviewedAt: new Date().toISOString() });
    return { already: false };
  });
  if (!outcome.already && (await isFinalized(challenge.id))) {
    try {
      await recomputePlacements(challenge);
    } catch (err) {
      console.error("Placement recompute after approval failed; will retry", challenge.id, err);
    }
  }
  return outcome;
}

// Reject: the same as marking a flagged result invalid (every point from the challenge removed,
// plus the 1-point penalty), under the result's flag lock so it can't race a flag review.
export async function rejectResult(challenge, userId, { reviewedBy }) {
  const key = resultKey(challenge.id, realEntryId(userId));
  return withLock(`flag:${key}`, async () => {
    const redis = getRedis();
    const p = await getParticipant(challenge.id, userId);
    if (!p || p.score == null) throw new StrengthError("Result not found.", 404);
    if (p.disqualified) throw new StrengthError("This result was already rejected.");
    const reviewedAt = new Date().toISOString();
    const existing = await redis.hget(CHALLENGE_FLAGS_KEY, key);
    await redis.hset(INVALID_RESULTS_KEY, {
      [key]: {
        key,
        challengeId: challenge.id,
        challengeTitle: challenge.title,
        unit: challenge.unit,
        entryId: realEntryId(userId),
        userId,
        athleteName: p.name,
        athleteInitials: p.initials,
        score: p.score,
        videoPath: p.videoPath || null,
        flags: existing?.flags || [],
        source: "strength_review",
        reviewedBy,
        reviewedAt,
      },
    });
    const penalty = await invalidateRealResult(challenge, userId, { reviewedBy });
    if (existing?.flags?.length) {
      await redis.hset(CHALLENGE_FLAGS_KEY, {
        [key]: { ...existing, flags: [], lastReview: { decision: "invalid", reviewedBy, reviewedAt } },
      });
    }
    return { penalty };
  });
}
