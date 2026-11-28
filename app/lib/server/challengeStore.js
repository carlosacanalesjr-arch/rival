// Server-only challenge participation + points logic. Imported only from app/api/** route
// handlers. Challenge definitions (titles, dates, seeded leaderboards) still come from
// mockData.js; everything a real signed-in user does — join, submit, leave, earn/lose points —
// lives in Redis (keys in app/lib/kv.js).
//
// Points rules:
//   +1 for joining a challenge, +1 for the first photo-backed result submitted to it
//   (resubmitting never earns again). Nothing else while the challenge is open.
//   When the challenge's end date passes: +15 / +10 / +5 for 1st / 2nd / 3rd.
//   Leaving removes every point earned from that challenge.
//   A result marked invalid removes every point earned from that challenge, plus 1 penalty
//   point; if the challenge is already finalized, everyone below moves up and placement
//   bonuses are re-awarded to match.
//   Totals never go below 0.
//
// Concurrency: updates are read-modify-write on single hash fields — fine for this prototype's
// traffic, but two simultaneous writes to the same user's total could drop one. A real database
// transaction (or a Redis Lua script) is the fix when this moves off prototype infrastructure.
import {
  getRedis,
  PARTICIPANTS_KEY,
  RESULT_PHOTOS_KEY,
  POINTS_KEY,
  PENALTIES_KEY,
  FINALIZED_KEY,
  INVALID_RESULTS_KEY,
  CHALLENGE_FLAGS_KEY,
  pointsLedgerKey,
  notificationsKey,
} from "@/app/lib/kv";
import { challenges } from "@/app/lib/mockData";
import { isChallengeEnded } from "@/app/lib/challengeDates";
import { resultKey } from "@/app/lib/challengeFlagReasons";

export const JOIN_POINTS = 1;
export const SUBMIT_POINTS = 1;
export const INVALID_PENALTY = 1;
export const PLACEMENT_BONUS = { 1: 15, 2: 10, 3: 5 };
const ORDINAL = { 1: "1st", 2: "2nd", 3: "3rd" };

// --- identity -------------------------------------------------------------------------------

// Same trust model as /api/reports: the caller's identity is client-asserted (there's no
// server-verifiable session in this app yet — see trainerAccess.js).
export function getCaller(request) {
  const userId = request.headers.get("x-user-id")?.trim() || null;
  const email = request.headers.get("x-user-email")?.trim().toLowerCase() || null;
  if (!userId || !/^[\w-]{1,64}$/.test(userId)) return null;
  return { userId, email };
}

export const realEntryId = (userId) => `u_${userId}`;
export const userIdFromEntryId = (entryId) => (entryId?.startsWith("u_") ? entryId.slice(2) : null);
export const participantKey = (challengeId, userId) => `${challengeId}:${userId}`;
export const photoPath = (challengeId, userId) =>
  `/api/challenges/photo/${encodeURIComponent(participantKey(challengeId, userId))}`;

export function getChallenge(id) {
  return challenges.find((c) => c.id === id) || null;
}

export function earnedPoints(p) {
  const pts = p?.points || {};
  return (pts.join || 0) + (pts.submit || 0) + (pts.placement || 0);
}

// What the client is allowed to see about its own participation (no email).
export function publicParticipation(p) {
  if (!p) return null;
  return {
    challengeId: p.challengeId,
    joinedAt: p.joinedAt,
    score: p.score ?? null,
    verification: p.verification ?? null,
    submittedAt: p.submittedAt ?? null,
    disqualified: Boolean(p.disqualified),
    pointsEarned: earnedPoints(p),
    placement: p.placementRank ?? null,
  };
}

// --- reads ----------------------------------------------------------------------------------

export async function getAllParticipants() {
  return Object.values((await getRedis().hgetall(PARTICIPANTS_KEY)) || {});
}

export async function getParticipant(challengeId, userId) {
  return (await getRedis().hget(PARTICIPANTS_KEY, participantKey(challengeId, userId))) || null;
}

export async function saveParticipant(p) {
  await getRedis().hset(PARTICIPANTS_KEY, { [participantKey(p.challengeId, p.userId)]: p });
}

export async function getRemovedSeedKeys() {
  return new Set((await getRedis().hkeys(INVALID_RESULTS_KEY)) || []);
}

export async function getPointsTotal(userId) {
  return (await getRedis().hget(POINTS_KEY, userId))?.total ?? 0;
}

// --- points + notifications -----------------------------------------------------------------

// Applies `delta`, flooring the total at 0. Returns { total, applied } where `applied` is what
// actually changed (e.g. -1 requested at a total of 0 applies 0).
export async function addPoints(userId, delta, { name = null, reason, challenge = null } = {}) {
  const redis = getRedis();
  const existing = (await redis.hget(POINTS_KEY, userId)) || { userId, name, total: 0 };
  const total = Math.max(0, (existing.total || 0) + delta);
  const applied = total - (existing.total || 0);
  await redis.hset(POINTS_KEY, {
    [userId]: { ...existing, name: name || existing.name, total, updatedAt: new Date().toISOString() },
  });
  const ledgerKey = pointsLedgerKey(userId);
  await redis.lpush(ledgerKey, {
    delta,
    applied,
    total,
    reason,
    challengeId: challenge?.id ?? null,
    challengeTitle: challenge?.title ?? null,
    at: new Date().toISOString(),
  });
  await redis.ltrim(ledgerKey, 0, 199);
  return { total, applied };
}

export async function notify(userId, { title, body }) {
  const id = `nt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await getRedis().hset(notificationsKey(userId), {
    [id]: { id, title, body, read: false, createdAt: new Date().toISOString() },
  });
}

export async function getUnreadCount(userId) {
  const all = Object.values((await getRedis().hgetall(notificationsKey(userId))) || {});
  return all.filter((n) => !n.read).length;
}

// --- leaderboards + placements --------------------------------------------------------------

// Seeded athletes (minus any an admin removed, minus the old local "You" placeholder rows) plus
// every real participant with a non-disqualified result, ranked by score (higher is better);
// ties go to whoever submitted first, seeded rows first.
export function buildLeaderboard(challenge, participants, removedSeedKeys) {
  const seed = challenge.leaderboard
    .filter((e) => !e.isSelf && !removedSeedKeys.has(resultKey(challenge.id, e.id)))
    .map((e) => ({ id: e.id, userId: null, name: e.name, initials: e.initials, score: e.score, submittedAt: "", proof: null }));

  const real = participants
    .filter((p) => p.challengeId === challenge.id && p.score != null && !p.disqualified)
    .map((p) => ({
      id: realEntryId(p.userId),
      userId: p.userId,
      name: p.name,
      initials: p.initials,
      score: p.score,
      submittedAt: p.submittedAt || "",
      proof: { photoUrl: photoPath(challenge.id, p.userId), verification: p.verification },
    }));

  return [...seed, ...real]
    .sort((a, b) => b.score - a.score || a.submittedAt.localeCompare(b.submittedAt))
    .map((e, i) => ({ ...e, rank: i + 1 }));
}

// Brings every real participant's placement bonus in line with the current leaderboard. Used
// both to award bonuses when a challenge first finalizes and to shift them after an invalid
// result is removed from a finalized challenge. Idempotent.
export async function recomputePlacements(challenge) {
  const [participants, removed] = await Promise.all([getAllParticipants(), getRemovedSeedKeys()]);
  const mine = participants.filter((p) => p.challengeId === challenge.id);
  const board = buildLeaderboard(challenge, mine, removed);
  const rankByUser = new Map(board.filter((e) => e.userId).map((e) => [e.userId, e.rank]));

  for (const p of mine) {
    const rank = p.disqualified ? null : rankByUser.get(p.userId) ?? null;
    const desired = PLACEMENT_BONUS[rank] || 0;
    const current = p.points?.placement || 0;
    const placementRank = desired ? rank : null;
    if (desired === current && (p.placementRank ?? null) === placementRank) continue;

    if (desired !== current) {
      await addPoints(p.userId, desired - current, { name: p.name, reason: "placement", challenge });
    }
    await saveParticipant({ ...p, points: { ...p.points, placement: desired }, placementRank });

    if (desired > current) {
      const moved = current > 0 ? "moved up to" : "placed";
      await notify(p.userId, {
        title: `You ${moved} ${ORDINAL[rank]} in ${challenge.title}`,
        body: `${desired - current} points have been added to your total.`,
      });
    }
  }
}

// Awards placement bonuses for every challenge whose end date has passed and hasn't been
// finalized yet. Called lazily from the challenge read endpoints (there's no scheduler in this
// app); HSETNX makes sure only one request finalizes each challenge.
export async function finalizeEndedChallenges() {
  const redis = getRedis();
  const ended = challenges.filter((c) => isChallengeEnded(c));
  if (ended.length === 0) return;
  const finalized = (await redis.hgetall(FINALIZED_KEY)) || {};
  for (const c of ended) {
    if (finalized[c.id]) continue;
    const claimed = await redis.hsetnx(FINALIZED_KEY, c.id, { finalizedAt: new Date().toISOString() });
    if (claimed) await recomputePlacements(c);
  }
}

export async function isFinalized(challengeId) {
  return Boolean(await getRedis().hexists(FINALIZED_KEY, challengeId));
}

// --- invalid results ------------------------------------------------------------------------

// Admin marked a real user's result invalid: strip every point earned from the challenge plus
// the penalty, disqualify them from it (hidden from the leaderboard, can't resubmit or rejoin),
// record the penalty for repeat-offender review, notify them, and re-rank placements if the
// challenge has already finalized.
export async function invalidateRealResult(challenge, userId, { reviewedBy }) {
  const redis = getRedis();
  const p = await getParticipant(challenge.id, userId);
  if (!p || p.disqualified) return null;

  const earned = earnedPoints(p);
  const { total, applied } = await addPoints(userId, -(earned + INVALID_PENALTY), {
    name: p.name,
    reason: "invalid_result",
    challenge,
  });

  const at = new Date().toISOString();
  await saveParticipant({
    ...p,
    disqualified: true,
    disqualifiedAt: at,
    points: { join: 0, submit: 0, placement: 0 },
    placementRank: null,
  });

  const history = (await redis.hget(PENALTIES_KEY, userId)) || { userId, name: p.name, email: p.email, count: 0, items: [] };
  await redis.hset(PENALTIES_KEY, {
    [userId]: {
      ...history,
      name: p.name,
      email: p.email,
      count: history.count + 1,
      items: [
        ...history.items,
        {
          challengeId: challenge.id,
          challengeTitle: challenge.title,
          score: p.score,
          unit: challenge.unit,
          pointsRemoved: earned,
          penalty: INVALID_PENALTY,
          pointsActuallyDeducted: -applied,
          totalAfter: total,
          reviewedBy,
          at,
        },
      ],
    },
  });

  const removedLine =
    earned > 0
      ? `The ${earned} point${earned === 1 ? "" : "s"} you earned from this challenge ${earned === 1 ? "was" : "were"} removed and 1 point has been deducted from your total.`
      : "1 point has been deducted from your total.";
  await notify(userId, {
    title: "Result marked invalid",
    body: `Your result for ${challenge.title} was reviewed and marked invalid. It has been removed from the leaderboard. ${removedLine}`,
  });

  if (await isFinalized(challenge.id)) await recomputePlacements(challenge);
  return { total, applied, earned };
}

// Leaving: removes the participant, their photo, every point earned from the challenge, and
// any open flags on their result.
export async function removeParticipant(challenge, p) {
  const redis = getRedis();
  const earned = earnedPoints(p);
  let total = await getPointsTotal(p.userId);
  if (earned > 0) {
    ({ total } = await addPoints(p.userId, -earned, { name: p.name, reason: "left_challenge", challenge }));
  }
  const key = participantKey(challenge.id, p.userId);
  await redis.hdel(PARTICIPANTS_KEY, key);
  await redis.hdel(RESULT_PHOTOS_KEY, key);
  const flagKey = resultKey(challenge.id, realEntryId(p.userId));
  const flagRecord = await redis.hget(CHALLENGE_FLAGS_KEY, flagKey);
  if (flagRecord?.flags?.length) await redis.hset(CHALLENGE_FLAGS_KEY, { [flagKey]: { ...flagRecord, flags: [] } });
  return { total };
}
