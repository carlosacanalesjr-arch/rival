// Server-only challenge participation + points logic. Imported only from app/api/** route
// handlers. Challenge definitions (titles, dates, seeded leaderboards) still come from
// mockData.js; everything a real signed-in user does — join, submit, leave, earn/lose points —
// lives in Redis (keys in app/lib/kv.js).
//
// Points rules (each change applies to both the lifetime and the spendable balance; see
// app/lib/server/pointsWallet.js — programs earn too, see app/lib/server/shopStore.js):
//   Finish rule (app/lib/challengePoints.js; every record with `pointsModel: "finish"`, i.e.
//   joined after it shipped): joining + the first entry are worth FINISH_POINTS, shown as pending
//   until the member finishes (Running: reaches the goal; competitive Strength: submits a video),
//   then paid once and stored as `points.finish` (syncFinishPoints). Un-finishing while the
//   challenge is open (deleting runs below the goal) takes them back to pending. If it ends
//   unfinished, nothing is paid: pending is worked out, never stored, so there's nothing to remove.
//   Older records keep the old rule: +1 for joining, +1 for the first result, paid straight away.
//   When the challenge's end date passes: +15 / +10 / +5 for 1st / 2nd / 3rd, only to members who
//   finished (see earnsPlacementBonus).
//   Leaving removes every point earned from that challenge (and any pending ones).
//   A result marked invalid removes every point earned from that challenge, plus 1 penalty
//   point; if the challenge is already finalized, everyone below moves up and placement
//   bonuses are re-awarded to match.
//   Totals never go below 0.
//   Strength (app/lib/strengthChallenges.js): training challenges earn nothing and have no
//   leaderboard. Competitive ones follow the rules above, except placement bonuses go only to
//   results an admin approved (reviewStatus "approved", /admin/strength).
//
// Concurrency:
//   - Points totals change only through pointsWallet.js's atomic Lua scripts, which apply a
//     delta and floor at 0, so simultaneous updates to one user's total can't overwrite each
//     other — even from different challenges.
//   - Everything that reads then rewrites a participant record (join, submit, leave, invalidate,
//     placement updates) runs under that user's lock (locks.js). That's what stops a double-tapped
//     Join/Submit from earning twice and a resubmit from undoing an admin's disqualification.
//   - Placement recomputes for a challenge are serialized by a per-challenge lock.
import { isHundredDays } from "@/app/lib/hundredDays";
import {
  getRedis,
  PARTICIPANTS_KEY,
  RESULT_PHOTOS_KEY,
  POINTS_KEY,
  POINTS_TOTALS_KEY,
  PENALTIES_KEY,
  FINALIZED_KEY,
  PLACEMENTS_DIRTY_KEY,
  INVALID_RESULTS_KEY,
  CHALLENGE_FLAGS_KEY,
  DISPUTES_KEY,
  pointsLedgerKey,
  notificationsKey,
  joinReminderSentKey,
  dailyReminderSentKey,
  pointsSnapshotKey,
  POINTS_SNAPSHOT_INDEX_KEY,
  POINTS_IDENTITY_KEY,
} from "@/app/lib/kv";
import { challenges } from "@/app/lib/mockData";
import { challengeToday, dueJoinReminders, getRunningGoalChallenge, isRunningGoalId, runDay } from "@/app/lib/runningGoals";
import { challengeEndsAt, isChallengeEnded, isChallengeOpen } from "@/app/lib/challengeDates";
import { disputeWindowClosesAt, OPEN_STATUSES } from "@/app/lib/challengeDisputes";
import { resultKey } from "@/app/lib/challengeFlagReasons";
import { isChallengeCategoryLaunched } from "@/app/lib/challengeCategories";
import { withLock, withUserLock, LockBusyError } from "@/app/lib/server/locks";
import { addToBothBalances, readBalances } from "@/app/lib/server/pointsWallet";
import { queuePointsAward } from "@/app/lib/server/pointsCelebrations";
import { CELEBRATED_REASONS } from "@/app/lib/pointsMessages";
import { recordActivity } from "@/app/lib/server/socialStore";
import {
  getCompetitiveStrengthChallenge,
  isCompetitiveStrength,
  isCompetitiveStrengthId,
  isTrainingChallenge,
  reviewsTopResults,
} from "@/app/lib/strengthChallenges";

import { registeredChallenge, registeredChallenges, withControls } from "@/app/lib/challengeRegistry";
import { formatChallengeScore } from "@/app/lib/customChallenges";
import { DIVISION_AWARDS } from "@/app/lib/leaderboardDivisions";
import { attemptCount } from "@/app/lib/challengeAttempts";
import { getHyroxTestChallenge, isHyroxTestId } from "@/app/lib/hyroxTests";
import { getDekaTestChallenge, isDekaTestId } from "@/app/lib/dekaTests";
import { getCatalogChallenge, isCatalogId } from "@/app/lib/testCatalog";
import { getWallBallChallenge, isWallBallId } from "@/app/lib/hyroxWallBalls";

import { JOIN_POINTS, SUBMIT_POINTS, PLACEMENT_BONUS, FINISH_POINTS, FINISH_POINTS_MODEL } from "@/app/lib/challengePoints";

export { JOIN_POINTS, SUBMIT_POINTS, PLACEMENT_BONUS, FINISH_POINTS, FINISH_POINTS_MODEL };
export const INVALID_PENALTY = 1;

// --- identity -------------------------------------------------------------------------------
// Callers are identified by app/lib/server/auth.js (verified Supabase access token).

export const realEntryId = (userId) => `u_${userId}`;
export const userIdFromEntryId = (entryId) => (entryId?.startsWith("u_") ? entryId.slice(2) : null);
export const participantKey = (challengeId, userId) => `${challengeId}:${userId}`;
export const photoPath = (challengeId, userId) =>
  `/api/challenges/photo/${encodeURIComponent(participantKey(challengeId, userId))}`;

// Seeded challenges from mockData.js, a running mileage goal for any week/month
// (app/lib/runningGoals.js builds those from their id), or a monthly competitive Strength challenge
// (strengthChallenges.js, also built from its id), or a monthly HYROX machine test (hyroxTests.js).
// Plus custom challenges from Admin > Challenges (customChallenges.js), once the route has loaded
// them (loadChallengeDefinitions in customChallengeStore.js). The admin's pause / end-early
// controls apply to the code-made ones here (custom ones carry their own).
export function getChallenge(id) {
  const builtIn = challenges.find((c) => c.id === id) || getRunningGoalChallenge(id) || getCompetitiveStrengthChallenge(id) || getHyroxTestChallenge(id) || getDekaTestChallenge(id) || getWallBallChallenge(id) || getCatalogChallenge(id);
  return builtIn ? withControls(builtIn) : registeredChallenge(id);
}

// Joined without points: custom challenges with points off (Admin > Challenges). Nothing is ever
// pending or paid on these records.
export const NO_POINTS_MODEL = "none";
export const earnsNoPoints = (p) => p?.pointsModel === NO_POINTS_MODEL;

// Running goals keep one photo per logged run, plus a copy of the newest under photoPath() so the
// leaderboard thumbnail and flag reviews work the same as every other challenge.
export const runPhotoKey = (challengeId, userId, runId) => `${participantKey(challengeId, userId)}:${runId}`;
export const runPhotoPath = (challengeId, userId, runId) =>
  `/api/challenges/photo/${encodeURIComponent(runPhotoKey(challengeId, userId, runId))}`;

// Running mileage goals pay placement bonuses only to members who reached the goal. Everyone who
// reached it has more miles than anyone who didn't, so the top 3 who reached it are always the
// top 3 on the board: a rank stays a rank, it just pays nothing without the goal.
// Strength: training challenges never pay; competitive ones pay only results an admin approved.
export function earnsPlacementBonus(challenge, p) {
  if (isTrainingChallenge(challenge)) return false;
  if (earnsNoPoints(p)) return false;
  if (challenge.custom) {
    if (!challenge.placementsEnabled) return false;
    if (usesFinishRule(p) && !isFinished(challenge, p)) return false;
    if (isCompetitiveStrength(challenge) && challenge.reviewTop3) return p?.reviewStatus === "approved";
    return challenge.kind !== "running-goal" || Boolean(p?.completedAt);
  }
  if (usesFinishRule(p) && !isFinished(challenge, p)) return false;
  if (reviewsTopResults(challenge)) return p?.reviewStatus === "approved";
  return challenge.kind !== "running-goal" || Boolean(p?.completedAt);
}

// Photo key for one logged run (running goals) or log (Strength training challenges).
export const logPhotoPath = (challengeId, userId, logId) => runPhotoPath(challengeId, userId, logId);

export function earnedPoints(p) {
  const pts = p?.points || {};
  return (pts.join || 0) + (pts.submit || 0) + (pts.finish || 0) + (pts.placement || 0);
}

// --- finish rule ------------------------------------------------------------------------------

export const usesFinishRule = (p) => p?.pointsModel === FINISH_POINTS_MODEL;

// Has the member finished? Running: reached the mileage goal. Competitive Strength: submitted a
// video. Anything else with a single result: submitted it. Training challenges: reached the target.
export function isFinished(challenge, p) {
  if (!p || p.disqualified) return false;
  if (challenge.kind === "running-goal" || isTrainingChallenge(challenge)) return Boolean(p.completedAt);
  if (isCompetitiveStrength(challenge)) return Boolean(p.videoPath) && p.score != null && (!challenge.photoRequired || Boolean(p.photoProof));
  return p.score != null;
}

// Points shown as pending: the finish points while the member is in, hasn't finished, and the
// challenge hasn't ended. Worked out, never stored.
export function pendingPoints(challenge, p, now = Date.now()) {
  if (!usesFinishRule(p) || p.disqualified || isFinished(challenge, p) || isChallengeEnded(challenge, now)) return 0;
  return FINISH_POINTS;
}

// Makes `points.finish` match whether the member has finished, paying or taking back the
// difference. Call under the user's lock, with the record as just saved; saves it again if it
// changes. Returns { participant, delta, total } (`total` only when points moved).
export async function syncFinishPoints(challenge, p) {
  if (!usesFinishRule(p) || p.disqualified) return { participant: p, delta: 0 };
  // Once a challenge has ended, what's earned stays earned.
  const desired = isFinished(challenge, p) ? FINISH_POINTS : isChallengeEnded(challenge) ? p.points?.finish || 0 : 0;
  const delta = desired - (p.points?.finish || 0);
  if (delta === 0) return { participant: p, delta: 0 };
  const updated = { ...p, points: { ...p.points, finish: desired }, finishedAt: desired ? p.finishedAt || new Date().toISOString() : null };
  await saveParticipant(updated);
  const { total } = await addPoints(p.userId, delta, {
    reason: delta > 0 ? "finished_challenge" : "unfinished_challenge",
    challenge,
    takeBack: delta < 0 ? -delta : 0,
  });
  return { participant: updated, delta, total };
}

// What the client is allowed to see about its own participation (no email).
export function publicParticipation(p) {
  if (!p) return null;
  const challenge = getChallenge(p.challengeId);
  return {
    challengeId: p.challengeId,
    joinedAt: p.joinedAt,
    // "finish" (points pending until finished) or null (the old rule: earned straight away).
    pointsModel: p.pointsModel ?? null,
    pendingPoints: challenge ? pendingPoints(challenge, p) : 0,
    finished: challenge ? isFinished(challenge, p) : false,
    score: p.score ?? null,
    verification: p.verification ?? null,
    submittedAt: p.submittedAt ?? null,
    disqualified: Boolean(p.disqualified),
    pointsEarned: earnedPoints(p),
    placement: p.placementRank ?? null,
    // Running goals only: every logged run (most recent run day first) and when the goal was reached.
    ...(Array.isArray(p.runs)
      ? {
          runs: [...p.runs]
            .sort((a, b) => runDay(b).localeCompare(runDay(a)) || b.at.localeCompare(a.at))
            .map((r) => ({
              id: r.id,
              miles: r.miles,
              date: runDay(r),
              verification: r.verification,
              at: r.at,
              photoUrl: runPhotoPath(p.challengeId, p.userId, r.id),
            })),
          completedAt: p.completedAt ?? null,
        }
      : {}),
    // Strength training challenges: every log (most recent day first) and when it was completed.
    ...(Array.isArray(p.logs)
      ? {
          logs: [...p.logs]
            .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))
            .map((l) => ({
              id: l.id,
              value: l.value,
              date: l.date,
              at: l.at,
              // The 100-day daily challenges take no photo, except an optional one on the mile a day.
              photoUrl: (p.rollingStart && !l.hasPhoto) || l.lift ? null : logPhotoPath(p.challengeId, p.userId, l.id),
              ...(l.fromRun ? { fromRun: true } : {}),
              // Olympic Weightlifting (liftLog.js): what was typed, the bodyweight, and the PR video's
              // state (never its path).
              ...(l.lift
                ? {
                    lift: {
                      entered: l.lift.entered || null,
                      bodyweightKg: l.lift.bodyweightKg ?? null,
                      rejected: Boolean(l.lift.rejected),
                      video: l.lift.video
                        ? {
                            seconds: l.lift.video.seconds ?? null,
                            reviewStatus: l.lift.video.reviewStatus ?? null,
                            expired: Boolean(l.lift.video.expiredAt),
                            deleteAfter: l.lift.video.deleteAfter ?? null,
                          }
                        : null,
                    },
                  }
                : {}),
            })),
          completedAt: p.completedAt ?? null,
        }
      : {}),
    // The 100-day daily challenges (app/lib/hundredDays.js): when their 100 days started, their version,
    // totals of days whose logs were folded away, and whether they're on the finishers' wall.
    ...(p.rollingStart
      ? { rollingStart: p.rollingStart, version: p.version || null, dayTotals: p.dayTotals || {}, wallOptIn: Boolean(p.wallOptIn) }
      : {}),
    // Competitive (video) challenges: how many attempts, and the earlier ones (challengeAttempts.js).
    ...(p.attempts != null || Array.isArray(p.pastAttempts)
      ? {
          attempts: attemptCount(p),
          pastAttempts: (p.pastAttempts || []).map((a) => ({ score: a.score, submittedAt: a.submittedAt ?? null, outcome: a.outcome })),
        }
      : {}),
    // Strength competitive challenges: the submitted video and the admin's review.
    ...(p.videoPath ? { hasVideo: true, videoSeconds: p.videoSeconds ?? null, reviewStatus: p.reviewStatus ?? null } : {}),
    // Video retention (videoRetention.js): when it's due to be deleted (after the notice), or gone.
    ...(p.videoExpiredAt ? { videoExpired: true } : p.videoDeleteAfter ? { videoDeleteAfter: p.videoDeleteAfter } : {}),
    // The code used and the proof kind (challengeProof.js), the monitor photo next to a video (HYROX
    // machine tests), and the leaderboard division it shows in.
    ...(p.proofKind ? { proofKind: p.proofKind } : {}),
    ...(p.activityDate ? { activityDate: p.activityDate } : {}),
    ...(p.photoProof ? { photoUrl: photoPath(p.challengeId, p.userId) } : {}),
    ...(p.proofCode ? { proofCode: p.proofCode } : {}),
    ...(p.division ? { division: { sex: p.division.sex, ageGroup: p.division.ageGroup ?? null } } : {}),
    // Open / Pro (HYROX Wall Balls), picked when joining.
    ...(p.competitionDivision ? { competitionDivision: p.competitionDivision } : {}),
  };
}

// --- reads ----------------------------------------------------------------------------------

export async function getAllParticipants() {
  return Object.values((await getRedis().hgetall(PARTICIPANTS_KEY)) || {});
}

export async function getParticipant(challengeId, userId) {
  return (await getRedis().hget(PARTICIPANTS_KEY, participantKey(challengeId, userId))) || null;
}

// Deletes a record outright, with no points changes (switching tiers before a challenge starts,
// when there's nothing logged yet). Call under the user's lock.
export async function deleteParticipantRecord(challengeId, userId) {
  const key = participantKey(challengeId, userId);
  await getRedis().hdel(PARTICIPANTS_KEY, key);
  await getRedis().hdel(RESULT_PHOTOS_KEY, key);
}

export async function saveParticipant(p) {
  await getRedis().hset(PARTICIPANTS_KEY, { [participantKey(p.challengeId, p.userId)]: p });
}

export async function getRemovedSeedKeys() {
  return new Set((await getRedis().hkeys(INVALID_RESULTS_KEY)) || []);
}

// Seeds the integer total from the legacy JSON record the first time a user's points are touched
// after this change. HSETNX means a concurrent seed (or a total that already exists) always wins.
async function migrateLegacyTotal(userId) {
  const redis = getRedis();
  if (await redis.hexists(POINTS_TOTALS_KEY, userId)) return;
  const legacy = await redis.hget(POINTS_KEY, userId);
  await redis.hsetnx(POINTS_TOTALS_KEY, userId, Math.max(0, Number(legacy?.total) || 0));
}

export async function getPointsTotal(userId) {
  await migrateLegacyTotal(userId);
  return Number(await getRedis().hget(POINTS_TOTALS_KEY, userId)) || 0;
}

// --- points + notifications -----------------------------------------------------------------

// Applies `delta` to both the lifetime and the spendable balance (pointsWallet.js), each floored
// at 0. Returns { total, applied, spendable } where `total` is the lifetime total and `applied` is
// what actually changed in it (e.g. -1 requested at a total of 0 applies 0).
// `takeBack`: how much of a negative delta is earned points being taken back (leaving, dropping
// below a goal, a result found invalid). What spendable can't cover is owed and comes out of the
// next points earned (pointsWallet.js); penalties leave it 0 and just stop at 0.
// Earning (a positive delta for a reason in CELEBRATED_REASONS) also queues the member's
// celebration pop-up and bell entry (pointsCelebrations.js). `rank`: the placement, for "placement".
export async function addPoints(userId, delta, { reason, challenge = null, program = null, takeBack = 0, rank = null } = {}) {
  await migrateLegacyTotal(userId);
  const { lifetime: total, lifetimeApplied: applied, spendable, spendableApplied, expired, owed } = await addToBothBalances(
    userId,
    delta,
    takeBack
  );
  if (expired > 0) await logPoints(userId, { reason: "spendable_expired", delta: 0, spendableDelta: -expired, total, spendable: 0 });
  await logPoints(userId, {
    delta,
    applied,
    total,
    spendableDelta: spendableApplied,
    spendable,
    ...(owed > 0 ? { owed } : {}),
    reason,
    challengeId: challenge?.id ?? null,
    challengeTitle: challenge?.title ?? null,
    programId: program?.id ?? null,
    programTitle: program?.title ?? null,
  });
  if (delta > 0 && CELEBRATED_REASONS.has(reason)) {
    // Best effort: a missed message must never undo or block the points themselves.
    await queuePointsAward(userId, {
      reason,
      points: delta,
      challenge,
      program,
      rank,
      spendable,
      spendableBefore: spendable - spendableApplied,
    }).catch((err) => console.error("Couldn't queue the points message", err));
  }
  if (delta > 0) await postPointsActivity(userId, reason, { challenge, program, rank });
  return { total, applied, spendable };
}

const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 >= 11 && n % 100 <= 13) || n % 10 > 3 ? 0 : n % 10]}`;

// The Friends feed (socialStore.js): a finished challenge, a placement, a finished program.
// Best effort, like the pop-up above.
async function postPointsActivity(userId, reason, { challenge, program, rank }) {
  if (reason === "finished_challenge" && challenge) {
    await recordActivity(userId, { kind: "challenge", title: `Finished ${challenge.title}`, ref: `finished:${challenge.id}` });
  } else if (reason === "placement" && challenge && rank) {
    await recordActivity(userId, { kind: "challenge", title: `Placed ${ordinal(rank)} in ${challenge.title}`, ref: `placement:${challenge.id}:${rank}` });
  } else if (reason === "program_complete" && program) {
    await recordActivity(userId, { kind: "workout", title: `Finished the ${program.title} program`, ref: `program:${program.id}` });
  }
}

// Appends to the member's points history (newest first, last 200 kept).
export async function logPoints(userId, entry) {
  const redis = getRedis();
  const ledgerKey = pointsLedgerKey(userId);
  await redis.lpush(ledgerKey, { ...entry, at: new Date().toISOString() });
  await redis.ltrim(ledgerKey, 0, 199);
}

// Both balances, after seeding/expiry. Lifetime is what leaderboards show.
export async function getBalances(userId) {
  await migrateLegacyTotal(userId);
  const { lifetime, spendable, expired, owed } = await readBalances(userId);
  if (expired > 0) await logPoints(userId, { reason: "spendable_expired", delta: 0, spendableDelta: -expired, total: lifetime, spendable });
  // `owed`: spendable points taken back that the balance couldn't cover yet (pointsWallet.js).
  return { lifetime, spendable, owed: owed || 0 };
}

// `action` is optional structured data the Notifications screen can act on, e.g.
// { type: "story_tag", storyId } renders a "Remove tag" button, and { type: "open_challenges" } a
// "View challenges" link.
export async function notify(userId, { title, body, action }) {
  const id = `nt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await getRedis().hset(notificationsKey(userId), {
    [id]: { id, title, body, ...(action ? { action } : {}), read: false, createdAt: new Date().toISOString() },
  });
}

// Running join reminders (runningGoals.js dueJoinReminders): in the days before a week/month
// starts, a member who hasn't joined any of its challenges gets one in-app reminder. Sent lazily
// when the member opens the app (the challenges state call), so there's no scheduled job.
// `joinedIds` is a Set of the challenge ids the member has joined.
export async function sendDueJoinReminders(userId, joinedIds, now = Date.now()) {
  for (const reminder of dueJoinReminders(now, isChallengeCategoryLaunched)) {
    if (reminder.challengeIds.some((id) => joinedIds.has(id))) continue;
    // Claim it first so two app loads at once can't both send it.
    const first = await getRedis().set(joinReminderSentKey(userId, reminder.key), 1, { nx: true, ex: 60 * 60 * 24 * 10 });
    if (!first) continue;
    await notify(userId, { title: reminder.title, body: reminder.body, action: { type: "open_challenges" } });
  }
}

// Daily challenge reminders: once a day (Central), for each challenge the member joined that is
// running now and that they haven't logged a run / submitted a result to yet. Several at once go
// out as one notification. Sent lazily, like the join reminders. `records` are the member's own
// participant records.
export async function sendDueDailyReminders(userId, records, now = Date.now()) {
  const day = challengeToday(now);
  const due = [];
  for (const p of records) {
    // The 100-day daily challenges have their own reminders: the pop-up when the app opens
    // (app/components/DailyChallengeReminder.js) and push (app/lib/server/pushStore.js).
    if (isHundredDays(p.challengeId)) continue;
    if (p.score != null || p.disqualified || p.logs?.length) continue;
    const challenge = getChallenge(p.challengeId);
    if (!challenge || challenge.paused || !isChallengeOpen(challenge, now)) continue;
    // Claim it first so two app loads at once can't both send it.
    const first = await getRedis().set(dailyReminderSentKey(userId, challenge.id, day), 1, { nx: true, ex: 60 * 60 * 48 });
    if (first) due.push(challenge);
  }
  if (due.length === 0) return;

  const verb = (c) =>
    c.kind === "running-goal" ? (c.sport && c.sport !== "run" ? "Log your first session" : "Log your first run") : isTrainingChallenge(c) ? "Log your first set" : "Submit your result";
  if (due.length === 1) {
    const [c] = due;
    await notify(userId, {
      title: `${verb(c)}: ${c.title}`,
      body:
        c.kind === "running-goal"
          ? `Every ${c.sport && c.sport !== "run" ? "session" : "run"} you log counts toward your goal.`
          : isTrainingChallenge(c)
            ? "Log your progress to keep yourself accountable."
            : isCompetitiveStrength(c)
              ? "Submit your video before the challenge ends."
              : "Submit a photo-backed result before the challenge ends.",
      action: { type: "open_challenge", challengeId: c.id },
    });
  } else {
    await notify(userId, {
      title: `${due.length} challenges need a result`,
      body: `You haven't logged a run or submitted a result yet in: ${due.map((c) => c.title).join(", ")}.`,
      action: { type: "open_challenges" },
    });
  }
}

export async function getUnreadCount(userId) {
  const all = Object.values((await getRedis().hgetall(notificationsKey(userId))) || {});
  return all.filter((n) => !n.read).length;
}

// --- leaderboards + placements --------------------------------------------------------------

// Seeded athletes (minus any an admin removed, minus the old local "You" placeholder rows) plus
// every real participant with a non-disqualified result, ranked by score (higher is better);
// ties go to whoever submitted first, seeded rows first.
// Running mileage goals also list members who've joined but not logged a run yet, at 0 miles
// (ties by join time). Every logged run is > 0 miles, so they always rank below anyone with runs,
// and with no goal reached they never earn a placement bonus (earnsPlacementBonus).
export function buildLeaderboard(challenge, participants, removedSeedKeys) {
  const seed = challenge.leaderboard
    .filter((e) => !e.isSelf && !removedSeedKeys.has(resultKey(challenge.id, e.id)))
    .map((e) => ({ id: e.id, userId: null, name: e.name, initials: e.initials, score: e.score, submittedAt: "", proof: null }));

  const runningGoal = challenge.kind === "running-goal";
  const real = participants
    // `disputeHidden`: judges upheld a dispute against it, and it can still be appealed.
    .filter((p) => p.challengeId === challenge.id && (p.score != null || runningGoal) && !p.disqualified && !p.disputeHidden)
    .map((p) => {
      const hasResult = p.score != null;
      return {
        id: realEntryId(p.userId),
        userId: p.userId,
        name: p.name,
        initials: p.initials,
        score: hasResult ? p.score : 0,
        submittedAt: (hasResult ? p.submittedAt : p.joinedAt) || "",
        // Men / Women and age group, for the division views (display only; leaderboardDivisions.js).
        division: { sex: p.division?.sex || null, ageGroup: p.division?.ageGroup || null },
        // Open / Pro (HYROX Wall Balls): a leaderboard of its own.
        competitionDivision: p.competitionDivision || null,
        proof: hasResult
          ? p.videoPath
            ? {
                videoPath: p.videoExpiredAt ? null : p.videoPath,
                ...(p.videoExpiredAt ? { videoExpired: true } : {}),
                verification: p.verification,
                reviewStatus: p.reviewStatus ?? null,
                ...(p.photoProof ? { photoUrl: photoPath(challenge.id, p.userId) } : {}),
              }
            : challenge.proofType === "none" || p.noProof
              ? null
              : { photoUrl: photoPath(challenge.id, p.userId), verification: p.verification }
          : null,
        noResult: !hasResult, // nothing to flag yet
        bonusEligible: earnsPlacementBonus(challenge, p),
      };
    });

  // Time trials: fastest (lowest) first. Running goals' members with no runs yet (0) stay last.
  const better = challenge.lowerIsBetter
    ? (a, b) => (a.noResult ? 1 : 0) - (b.noResult ? 1 : 0) || a.score - b.score
    : (a, b) => b.score - a.score;
  const sorted = [...seed, ...real].sort((a, b) => better(a, b) || a.submittedAt.localeCompare(b.submittedAt));
  // `rank` is overall. `divisionRank` is the place within Men or Women (display only), and
  // `awardRank` is what placement bonuses and the top-3 review go by: overall, unless
  // DIVISION_AWARDS (leaderboardDivisions.js) is on. Members with no gender set have no division.
  // Challenges with competition divisions (HYROX Wall Balls: Open / Pro) also rank each one on its
  // own (`competitionRank`), and pay the top 3 of each when `awardsByCompetitionDivision`.
  const counts = new Map();
  const compCounts = new Map();
  const byComp = Boolean(challenge.competitionDivisions);
  return sorted.map((e, i) => {
    const sex = e.division?.sex || null;
    const divisionRank = sex ? (counts.get(sex) || 0) + 1 : null;
    if (sex) counts.set(sex, divisionRank);
    const comp = byComp ? e.competitionDivision || null : null;
    const competitionRank = comp ? (compCounts.get(comp) || 0) + 1 : null;
    if (comp) compCounts.set(comp, competitionRank);
    const awardRank = byComp && challenge.awardsByCompetitionDivision ? competitionRank : DIVISION_AWARDS ? divisionRank : i + 1;
    return { ...e, rank: i + 1, divisionRank, ...(byComp ? { competitionRank } : {}), awardRank };
  });
}

// Brings every real participant's placement bonus in line with the current leaderboard. Used
// both to award bonuses when a challenge first finalizes and to shift them after an invalid
// result is removed from a finalized challenge. Idempotent.
//
// Callers never wait on each other: each marks the challenge dirty, then tries the challenge's
// placements lock once. Whoever holds it keeps recomputing until the dirty mark is gone — and
// re-checks after releasing — so a request that found the lock busy can simply return, knowing
// its change will be picked up. If a run fails, the mark is restored and finalizeEndedChallenges
// retries it on a later request.
export async function recomputePlacements(challenge) {
  const redis = getRedis();
  await redis.hset(PLACEMENTS_DIRTY_KEY, { [challenge.id]: 1 });
  while (await redis.hexists(PLACEMENTS_DIRTY_KEY, challenge.id)) {
    try {
      await withLock(
        `placements:${challenge.id}`,
        async () => {
          while (await redis.hdel(PLACEMENTS_DIRTY_KEY, challenge.id)) {
            try {
              await recomputePlacementsLocked(challenge);
            } catch (err) {
              await redis.hset(PLACEMENTS_DIRTY_KEY, { [challenge.id]: 1 });
              throw err;
            }
          }
        },
        // Generous TTL: a big challenge takes a few Redis round trips per participant.
        { ttlMs: 120_000, waitMs: 0 }
      );
    } catch (err) {
      if (err instanceof LockBusyError) return; // the current holder will see the dirty mark
      throw err;
    }
  }
}

async function recomputePlacementsLocked(challenge) {
  const [participants, removed] = await Promise.all([getAllParticipants(), getRemovedSeedKeys()]);
  const mine = participants.filter((p) => p.challengeId === challenge.id);
  const board = buildLeaderboard(challenge, mine, removed);
  const rankByUser = new Map(board.filter((e) => e.userId).map((e) => [e.userId, e.awardRank]));

  for (const { userId } of mine) {
    await withUserLock(userId, async () => {
      // Re-read under the user's lock: their record may have changed (e.g. disqualified) since
      // the snapshot above. If it did, the invalidation that changed it re-runs this recompute
      // right after, under the same challenge lock, with a fresh board.
      const p = await getParticipant(challenge.id, userId);
      if (!p) return;
      const rank = p.disqualified ? null : rankByUser.get(userId) ?? null;
      const desired = earnsPlacementBonus(challenge, p) ? PLACEMENT_BONUS[rank] || 0 : 0;
      const current = p.points?.placement || 0;
      const placementRank = desired ? rank : null;
      if (desired === current && (p.placementRank ?? null) === placementRank) return;

      if (desired !== current) {
        // A higher placement pops up and goes in the bell (pointsCelebrations.js).
        await addPoints(userId, desired - current, { reason: "placement", challenge, rank });
      }
      await saveParticipant({ ...p, points: { ...p.points, placement: desired }, placementRank });
    });
  }
}

// Ids of challenges with a dispute or appeal still open (app/lib/server/disputeStore.js).
export async function challengesWithOpenDisputes() {
  const all = Object.values((await getRedis().hgetall(DISPUTES_KEY)) || {});
  return new Set(all.filter((d) => OPEN_STATUSES.has(d.status)).map((d) => d.challengeId));
}

// When a challenge's placement points can be paid: its dispute window (challengeDisputes.js) has
// closed. Null for challenges that never pay placements.
export const placementsPayableAt = (challenge) => disputeWindowClosesAt(challenge, challengeEndsAt(challenge));

// Awards placement bonuses for every challenge whose dispute window (48 hours after its end) has
// closed with no dispute or appeal still open, and that hasn't been finalized yet, and retries any recompute left dirty by a failed run. Called lazily from the
// challenge read endpoints (there's no scheduler in this app); HSETNX makes sure only one request
// finalizes each challenge. Never throws — a page load shouldn't fail over bonus bookkeeping.
export async function finalizeEndedChallenges() {
  const redis = getRedis();
  // Running goals aren't in mockData.js: find the ones anybody joined from the participant keys
  // (`${challengeId}:${userId}`).
  const participantKeys = (await redis.hkeys(PARTICIPANTS_KEY)) || [];
  // The same for the monthly competitive Strength challenges.
  const generatedIds = [
    ...new Set(participantKeys.map((k) => k.split(":")[0]).filter((id) => isRunningGoalId(id) || isCompetitiveStrengthId(id) || isHyroxTestId(id) || isDekaTestId(id) || isWallBallId(id) || isCatalogId(id))),
  ].filter((id) => !challenges.some((c) => c.id === id));
  const runningGoals = generatedIds.map(getChallenge).filter(Boolean);
  // Training challenges have no leaderboard, so nothing to finalize. Custom challenges come from
  // the registry (loaded by the route); seeds get the admin's end-early control via getChallenge.
  const ended = [...challenges.map((c) => getChallenge(c.id)), ...runningGoals, ...registeredChallenges()].filter(
    (c) => c && !isTrainingChallenge(c) && isChallengeEnded(c)
  );
  if (ended.length === 0) return;
  const [finalized, dirty, disputed] = await Promise.all([
    redis.hgetall(FINALIZED_KEY),
    redis.hkeys(PLACEMENTS_DIRTY_KEY),
    challengesWithOpenDisputes(),
  ]);
  const dirtySet = new Set(dirty || []);
  const now = Date.now();
  for (const c of ended) {
    try {
      if (!finalized?.[c.id]) {
        // Placement points stay pending through the dispute window and any open dispute/appeal.
        if (now < (placementsPayableAt(c) ?? 0) || disputed.has(c.id)) continue;
        // Under the challenge's dispute lock, so a dispute filed at the last moment either lands
        // first (and holds this back) or is refused because this finalized.
        const claimed = await withLock(`dispute:${c.id}`, async () => {
          if ((await challengesWithOpenDisputes()).has(c.id)) return false;
          return redis.hsetnx(FINALIZED_KEY, c.id, { finalizedAt: new Date().toISOString() });
        });
        if (claimed) await recomputePlacements(c);
      } else if (dirtySet.has(c.id)) {
        await recomputePlacements(c);
      }
    } catch (err) {
      console.error("Placement recompute failed; will retry on a later request", c.id, err);
    }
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
// `silent`: don't send the usual "Result marked invalid" notification (disputes send their own,
// following the member's settings). `source` labels the penalty in the admin's history.
export async function invalidateRealResult(challenge, userId, { reviewedBy, silent = false, source = null }) {
  const outcome = await withUserLock(userId, () => invalidateLocked(challenge, userId, { reviewedBy, silent, source }));
  // Outside the user lock (lock order: placements → user). The invalidation itself is already
  // committed, so a recompute failure is logged and left dirty for a later retry, not surfaced.
  if (outcome && (await isFinalized(challenge.id))) {
    try {
      await recomputePlacements(challenge);
    } catch (err) {
      console.error("Placement recompute after invalidation failed; will retry", challenge.id, err);
    }
  }
  return outcome;
}

async function invalidateLocked(challenge, userId, { reviewedBy, silent, source }) {
  const redis = getRedis();
  const p = await getParticipant(challenge.id, userId);
  if (!p || p.disqualified) return null;

  const earned = earnedPoints(p);
  const { total, applied } = await addPoints(userId, -(earned + INVALID_PENALTY), {
    reason: "invalid_result",
    challenge,
  });

  const at = new Date().toISOString();
  await saveParticipant({
    ...p,
    disqualified: true,
    disqualifiedAt: at,
    disputeHidden: false,
    points: { join: 0, submit: 0, finish: 0, placement: 0 },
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
          ...(source ? { source } : {}),
          at,
        },
      ],
    },
  });

  const removedLine =
    earned > 0
      ? `The ${earned} point${earned === 1 ? "" : "s"} you earned from this challenge ${earned === 1 ? "was" : "were"} removed and 1 point has been deducted from your total.`
      : "1 point has been deducted from your total.";
  if (!silent) await notify(userId, {
    title: "Result marked invalid",
    body: `Your result for ${challenge.title} was reviewed and marked invalid. It has been removed from the leaderboard. ${removedLine}`,
  });

  return { total, applied, earned };
}

// Leaving: removes the participant, their photo, and every point earned from the challenge.
// Call under the user's lock; then call clearOpenFlags *after* releasing it (lock order).
export async function removeParticipant(challenge, p) {
  const redis = getRedis();
  const earned = earnedPoints(p);
  let total = await getPointsTotal(p.userId);
  if (earned > 0) {
    ({ total } = await addPoints(p.userId, -earned, { reason: "left_challenge", challenge, takeBack: earned }));
  }
  const key = participantKey(challenge.id, p.userId);
  await redis.hdel(PARTICIPANTS_KEY, key);
  await redis.hdel(
    RESULT_PHOTOS_KEY,
    key,
    ...[...(p.runs || []), ...(p.logs || [])].map((r) => runPhotoKey(challenge.id, p.userId, r.id))
  );
  return { total };
}

// What a flag record shows the admin about a real member's result, from the server's own data:
// athlete, score, and the proof (photo, video, or every logged run's photo).
export function realResultSnapshot(challengeId, userId, p) {
  return {
    userId,
    athleteName: p.name,
    athleteInitials: p.initials,
    score: p.score,
    // Formatted the challenge's way ("7:32.3", "512 m"), for times and meters.
    scoreText: getChallenge(challengeId)?.scoreFormat ? formatChallengeScore(getChallenge(challengeId), p.score) : null,
    photoUrl: p.videoPath && !p.photoProof ? null : photoPath(challengeId, userId),
    // Anti-cheating (challengeProof.js): the one-time code to look for, what kind of proof it is,
    // a screenshot's activity date, and any duplicate photo/video found.
    proofCode: p.proofCode || null,
    proofKind: p.proofKind || null,
    activityDate: p.activityDate || null,
    duplicateMedia: p.duplicateMedia || null,
    // Strength competitive: the result's video (the admin page gets a signed link to it).
    videoPath: p.videoExpiredAt ? null : p.videoPath || null,
    videoExpired: Boolean(p.videoExpiredAt),
    // Running goals: every logged run, so the admin can check each photo.
    runs: Array.isArray(p.runs)
      ? p.runs.map((r) => ({
          miles: r.miles,
          at: r.at,
          date: r.date || null,
          photoUrl: runPhotoPath(challengeId, userId, r.id),
          proofCode: r.proofCode || null,
          proofKind: r.proofKind || null,
          duplicateMedia: r.duplicateMedia || null,
        }))
      : null,
    // Strength training: every log, the same way.
    logs: Array.isArray(p.logs)
      ? p.logs.map((l) => ({
          value: l.value,
          at: l.at,
          date: l.date || null,
          photoUrl: logPhotoPath(challengeId, userId, l.id),
          proofCode: l.proofCode || null,
          proofKind: l.proofKind || null,
          duplicateMedia: l.duplicateMedia || null,
        }))
      : null,
  };
}

// Puts a member's result in the admin review queue (/admin/flags) without a member reporting it,
// e.g. a single run over REVIEW_MILES_PER_RUN. The flag has no reporter email, so it never blocks
// a member from flagging the same result. Takes the result's flag lock: call it *without* holding
// the user lock (lock order: flag → user).
export async function flagForReview(challenge, userId, { reason, note = null }) {
  const key = resultKey(challenge.id, realEntryId(userId));
  await withLock(`flag:${key}`, async () => {
    const redis = getRedis();
    const p = await getParticipant(challenge.id, userId);
    if (!p || p.score == null || p.disqualified) return;
    const existing = await redis.hget(CHALLENGE_FLAGS_KEY, key);
    const flag = { reporterEmail: null, automatic: true, reason, note, createdAt: new Date().toISOString() };
    await redis.hset(CHALLENGE_FLAGS_KEY, {
      [key]: {
        ...(existing || { key, challengeId: challenge.id, entryId: realEntryId(userId), createdAt: flag.createdAt }),
        challengeTitle: challenge.title,
        unit: challenge.unit,
        ...realResultSnapshot(challenge.id, userId, p),
        flags: [...(existing?.flags || []), flag],
        reporters: existing?.reporters || [],
      },
    });
  });
}

// Clears any open flags on a member's result (after they leave), under that result's flag lock.
export async function clearOpenFlags(challengeId, userId) {
  const flagKey = resultKey(challengeId, realEntryId(userId));
  await withLock(`flag:${flagKey}`, async () => {
    const redis = getRedis();
    const record = await redis.hget(CHALLENGE_FLAGS_KEY, flagKey);
    if (record?.flags?.length) await redis.hset(CHALLENGE_FLAGS_KEY, { [flagKey]: { ...record, flags: [] } });
  });
}

// --- global points leaderboard --------------------------------------------------------------

const HOUR_MS = 60 * 60 * 1000;
const TREND_WINDOW_MS = 24 * HOUR_MS;
const SNAPSHOT_TTL_SECONDS = 50 * 60 * 60; // a bit over 2 days, so a 24h-old one always exists

const hourBucket = (ms) => new Date(ms).toISOString().slice(0, 13); // "2026-11-28T14"
const bucketStart = (hour) => Date.parse(`${hour}:00:00Z`);

// Competition ranks (1, 2, 2, 4) for a { userId: total } map, members with points > 0 only.
function competitionRanks(totalsByUser) {
  const sorted = Object.entries(totalsByUser)
    .filter(([, t]) => t > 0)
    .sort((a, b) => b[1] - a[1]);
  const ranks = new Map();
  sorted.forEach(([userId, total], i) => {
    ranks.set(userId, i > 0 && total === sorted[i - 1][1] ? ranks.get(sorted[i - 1][0]) : i + 1);
  });
  return ranks;
}

// Records this hour's snapshot if nobody has yet (SET NX — concurrent requests can't double-write)
// and returns the baseline to compare against: the newest snapshot at least 24h old, or — while
// tracking is younger than a day — the oldest snapshot at least an hour old. null if none yet.
async function snapshotAndGetBaseline(currentTotals, now = Date.now()) {
  const redis = getRedis();
  const hours = ((await redis.hkeys(POINTS_SNAPSHOT_INDEX_KEY)) || []).sort();
  const thisHour = hourBucket(now);

  if (!hours.includes(thisHour)) {
    const written = await redis.set(pointsSnapshotKey(thisHour), currentTotals, { nx: true, ex: SNAPSHOT_TTL_SECONDS });
    // Index it even if another request wrote the snapshot first (or a request died between the
    // SET and this HSET) — re-adding an existing field is harmless.
    await redis.hset(POINTS_SNAPSHOT_INDEX_KEY, { [thisHour]: 1 });
    if (written === "OK") {
      const stale = hours.filter((h) => now - bucketStart(h) > SNAPSHOT_TTL_SECONDS * 1000);
      if (stale.length) await redis.hdel(POINTS_SNAPSHOT_INDEX_KEY, ...stale);
    }
  }

  const candidates = hours.filter((h) => h !== thisHour && now - bucketStart(h) >= HOUR_MS);
  const dayOld = candidates.filter((h) => now - bucketStart(h) >= TREND_WINDOW_MS);
  const baselineHour = dayOld.length ? dayOld[dayOld.length - 1] : candidates[0];
  if (!baselineHour) return null;
  const snapshot = await redis.get(pointsSnapshotKey(baselineHour));
  return snapshot && typeof snapshot === "object" ? { hour: baselineHour, totals: snapshot } : null;
}

// Every member with points > 0, highest first. Ties share a rank (1, 2, 2, 4) and are listed by
// name. Each row carries `trend`: "up" / "down" (with `change` = places moved), "same", or "new"
// (not ranked at the baseline), compared with about 24 hours ago — see snapshotAndGetBaseline. Names/initials come from the member's most recent challenge record, or for members who've
// only earned from programs, the name saved with their program points.
// Returns { entries: top `limit`, me: the caller's own row or null, players: total ranked }.
export async function getPointsLeaderboard({ limit, callerId }) {
  const redis = getRedis();
  const [totals, legacy, participants, extraIdentities] = await Promise.all([
    redis.hgetall(POINTS_TOTALS_KEY),
    redis.hgetall(POINTS_KEY),
    getAllParticipants(),
    redis.hgetall(POINTS_IDENTITY_KEY),
  ]);

  // Totals live in POINTS_TOTALS_KEY; members whose points haven't been touched since that key
  // was introduced still only have a legacy record.
  const byUser = new Map();
  for (const [userId, rec] of Object.entries(legacy || {})) byUser.set(userId, Number(rec?.total) || 0);
  for (const [userId, total] of Object.entries(totals || {})) byUser.set(userId, Number(total) || 0);

  const currentTotals = Object.fromEntries([...byUser].filter(([, t]) => t > 0));
  const baseline = await snapshotAndGetBaseline(currentTotals);
  const pastRanks = baseline ? competitionRanks(baseline.totals) : null;

  // Members who've only earned from programs have no challenge record; programs save their name
  // in POINTS_IDENTITY_KEY instead. A challenge record, when there is one, wins.
  const identity = new Map();
  for (const [userId, rec] of Object.entries(extraIdentities || {})) {
    if (rec?.name) identity.set(userId, { name: rec.name, initials: rec.initials || "?", joinedAt: "" });
  }
  for (const p of participants) {
    const prev = identity.get(p.userId);
    if (!prev || !prev.joinedAt || (p.joinedAt || "") > prev.joinedAt) {
      identity.set(p.userId, { name: p.name, initials: p.initials, joinedAt: p.joinedAt || "" });
    }
  }

  const ranked = [...byUser]
    .filter(([, total]) => total > 0)
    .map(([userId, total]) => ({
      userId,
      total,
      name: identity.get(userId)?.name || "Athlete",
      initials: identity.get(userId)?.initials || "?",
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  let rank = 0;
  const rows = ranked.map((r, i) => {
    if (i === 0 || r.total !== ranked[i - 1].total) rank = i + 1;
    let trend = "same";
    let change = 0;
    if (pastRanks) {
      const past = pastRanks.get(r.userId);
      if (past == null) trend = "new";
      else if (past !== rank) {
        trend = past > rank ? "up" : "down";
        change = Math.abs(past - rank);
      }
    }
    return {
      id: realEntryId(r.userId),
      rank,
      name: r.name,
      initials: r.initials,
      points: r.total,
      isSelf: r.userId === callerId,
      trend,
      change,
    };
  });

  return {
    entries: rows.slice(0, limit),
    me: rows.find((r) => r.isSelf) ?? null,
    players: rows.length,
    trendSince: baseline?.hour ? new Date(bucketStart(baseline.hour)).toISOString() : null,
  };
}
