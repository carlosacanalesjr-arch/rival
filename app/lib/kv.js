import { Redis } from "@upstash/redis";

// Server-only — the Upstash REST token must never reach the client bundle. This file is only
// ever imported from app/api/**/route.js handlers, which run exclusively on the server.
//
// Lazily constructed (not built at module scope) because `next build`'s page-data-collection
// step imports every route module to inspect its config exports (e.g. `dynamic`) without ever
// calling the handlers — constructing the client eagerly there would run before real request-time
// env vars are guaranteed to be present and crash the build on an invalid placeholder URL.
let client;

export function getRedis() {
  if (!client) {
    client = new Redis({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
    });
  }
  return client;
}

export const REPORTS_KEY = "rival:reports";

// Open flags on challenge leaderboard results, one hash field per flagged result
// (`${challengeId}:${entryId}` -> record with every individual flag on it).
export const CHALLENGE_FLAGS_KEY = "rival:challenge-flags";
// Results an admin reviewed and marked invalid (same field key) — leaderboards filter these out.
export const INVALID_RESULTS_KEY = "rival:invalid-results";

// --- Challenge participation, points, penalties, notifications (see app/lib/server/challengeStore.js)
// `${challengeId}:${userId}` -> participant record (joined, result, points earned from it)
export const PARTICIPANTS_KEY = "rival:challenge-participants";
// `${challengeId}:${userId}` -> proof photo data URL (kept out of PARTICIPANTS_KEY so listing
// participants never pulls every photo)
export const RESULT_PHOTOS_KEY = "rival:result-photos";
// userId -> integer points total. Plain integers (not JSON objects) so the floor-at-0 add can run
// as one atomic Lua script (see addPoints in challengeStore.js).
export const POINTS_TOTALS_KEY = "rival:points-totals";
// Legacy: userId -> { userId, name, total }. Read once per user to seed POINTS_TOTALS_KEY.
export const POINTS_KEY = "rival:points";
// userId -> { userId, name, email, count, items: [...] } — admin repeat-offender history
export const PENALTIES_KEY = "rival:penalties";
// challengeId -> { finalizedAt } once placement bonuses have been awarded
export const FINALIZED_KEY = "rival:finalized-challenges";
// challengeId -> 1 while a finalized challenge's placement bonuses need recomputing
export const PLACEMENTS_DIRTY_KEY = "rival:placements-dirty";
export const pointsLedgerKey = (userId) => `rival:points-ledger:${userId}`;
// Hourly snapshots of every member's points total, for leaderboard trend arrows. Each snapshot is
// its own auto-expiring key; the index hash (hour -> 1) lets a request find one without scanning.
export const pointsSnapshotKey = (hour) => `rival:points-snapshot:${hour}`;
export const POINTS_SNAPSHOT_INDEX_KEY = "rival:points-snapshot-index";
export const notificationsKey = (userId) => `rival:notifications:${userId}`;
// Set once a member has been sent the Running join reminder for a week/month (`key` from
// dueJoinReminders in runningGoals.js, e.g. "week-2026-12-14"), so it's sent once. Expires after
// that week/month has started.
export const joinReminderSentKey = (userId, key) => `rival:join-reminder-sent:${userId}:${key}`;
// Set once a member has been sent the daily challenge reminder for a challenge on a given day
// (YYYY-MM-DD, Central), so it's sent at most once a day. Expires after two days.
export const dailyReminderSentKey = (userId, challengeId, day) =>
  `rival:daily-reminder-sent:${userId}:${challengeId}:${day}`;
// `${storyId}:${userId}` set once a tagged user has been notified, so re-calling the tag
// notification endpoint for the same story can't notify them again. Expires after the story does.
export const storyTagNotifiedKey = (storyId, userId) => `rival:story-tag-notified:${storyId}:${userId}`;

// --- Spendable points + Shop redemptions (see app/lib/server/shopStore.js)
// POINTS_TOTALS_KEY above is each member's *lifetime* points (leaderboards, badges); shopping never
// lowers it. These hold the second balance, which redeeming does lower.
// userId -> integer spendable points. Seeded from the lifetime total the first time it's touched.
export const POINTS_SPENDABLE_KEY = "rival:points-spendable";
// userId -> epoch ms of the member's last points activity (earning or redeeming). Spendable points
// expire after SPENDABLE_INACTIVITY_MONTHS without any.
// userId -> spendable points still owed from a take-back that hit 0 (pointsWallet.js).
export const POINTS_SPENDABLE_OWED_KEY = "rival:points-spendable-owed";
export const POINTS_ACTIVITY_KEY = "rival:points-last-activity";
// userId -> { name, initials } for members who earn points outside challenges (programs), so the
// leaderboard can still name them.
export const POINTS_IDENTITY_KEY = "rival:points-identity";
// `${programId}:w${week}` / `${programId}:complete` fields, one hash per member: what programs
// have already earned, so each week and each program pays out once.
export const programAwardsKey = (userId) => `rival:program-awards:${userId}`;
// code -> redemption record (JSON)
export const SHOP_CODES_KEY = "rival:shop-codes";
// code -> "active" | "used" | "refunded". Plain strings, so a status change and its refund can run
// as one atomic script (see shopStore.js).
export const SHOP_CODE_STATUS_KEY = "rival:shop-code-status";
// code -> 1, one hash per member: every code they've redeemed.
export const shopUserCodesKey = (userId) => `rival:shop-user-codes:${userId}`;

// --- Programs ↔ challenges (see app/lib/server/programChallengeStore.js)
// programId -> { at } for each program day a member checked off on a given day (YYYY-MM-DD,
// Central), so the daily reminder can remind them to log it. Expires after two days.
export const programWorkoutsKey = (userId, day) => `rival:program-workouts:${userId}:${day}`;
// programId -> { count, day }: how many times the member tapped "Not now" on that program's
// challenge suggestion, and the day they last did.
export const challengeSuggestionDismissalsKey = (userId) => `rival:challenge-suggestion-dismissals:${userId}`;

// --- Challenge disputes and judging (see app/lib/server/disputeStore.js)
// disputeId -> dispute record (requester, accused, reason, judges and votes, decision, appeal)
export const DISPUTES_KEY = "rival:challenge-disputes";
// Dispute notifications waiting to be delivered to a member: sent (or dropped, if they turned
// "Disputes and judging" off) the next time they open the app, when their settings can be read.
export const disputeInboxKey = (userId) => `rival:dispute-inbox:${userId}`;

// --- Points celebrations (see app/lib/server/pointsCelebrations.js)
// id -> award or pending points not shown to the member yet (the pop-up)
export const pointsCelebrationsKey = (userId) => `rival:points-celebrations:${userId}`;
// id -> award waiting to go in the notification bell (sent, or dropped if "Points updates" is off,
// the next time the member opens the app, when their settings can be read)
export const pointsNoticeInboxKey = (userId) => `rival:points-notice-inbox:${userId}`;
// userId -> tier percents the member was shown "You've unlocked X% off" for. A tier leaves the
// list when their spendable points drop below it, so coming back to it shows the prompt again.
export const POINTS_TIER_PROMPTS_KEY = "rival:points-tier-prompts";
// AI lift coaching uses this month (lift analyzer, app/api/lift-analyzer/coach): a counter per
// member per month ("2026-12"), expiring after the month is over.
export const liftCoachUsageKey = (userId, month) => `rival:lift-coach-usage:${userId}:${month}`;
// AI taper notes this month (event tapering, app/api/taper-note): a counter per member per month,
// expiring after the month is over.
export const taperNoteUsageKey = (userId, month) => `rival:taper-note-usage:${userId}:${month}`;

// --- Anti-cheating checks on every submission (see app/lib/server/proofStore.js)
// The one-time code a member was shown when they tapped "Submit result": { code, issuedAt,
// expiresAt }, expiring after PROOF_CODE_MINUTES (app/lib/hyroxTests.js).
export const proofCodeKey = (challengeId, userId) => `rival:proof-code:${challengeId}:${userId}`;
// "<kind>:<hash>" -> [{ challengeId, userId, at }]: every submission's exact photo/video hashes, so a
// file used again (by anyone, in any challenge) is caught.
export const MEDIA_HASHES_KEY = "rival:media-hashes";
// "<challengeId>:<userId>" -> { challengeId, userId, photo, video, at }: each result's picture
// fingerprints (64-bit difference hashes), compared for near-identical images.
export const MEDIA_FINGERPRINTS_KEY = "rival:media-fingerprints";

// --- Challenge video retention (see app/lib/server/videoRetentionStore.js)
// The admin's retention setting (days after results are final), set at /admin/storage.
export const VIDEO_RETENTION_DAYS_KEY = "rival:video-retention-days";
// The last run of the retention job: { at, noticed, deleted, held, errors }.
export const VIDEO_RETENTION_LAST_RUN_KEY = "rival:video-retention-last-run";

// --- Olympic Weightlifting PR tracking (see app/lib/server/liftStore.js)
// Per member: "YYYY-MM" -> { points, awardedAt, challengeId, logId }, the monthly PR points paid,
// and "badges" -> [badge keys] already announced.
export const liftAwardsKey = (userId) => `rival:lift-pr-awards:${userId}`;
// id -> a dispute of one PR video: { id, challengeId, userId, logId, requesterId, reason, status, ... }
export const LIFT_DISPUTES_KEY = "rival:lift-pr-disputes";
// Safety Prep (app/lib/safetyPrep.js): a member's followed agencies, standards group, practice
// assessment attempts and readiness badges, as one JSON value.
export const safetyPrepKey = (userId) => `rival:safety-prep:${userId}`;
// The Kairos Ready Test (app/lib/readyTest.js) and HYROX sims (app/lib/hyroxSims.js): a member's
// tests / sim logs, as one JSON value each.
export const readyTestKey = (userId) => `rival:ready-test:${userId}`;
export const hyroxSimsKey = (userId) => `rival:hyrox-sims:${userId}`;
