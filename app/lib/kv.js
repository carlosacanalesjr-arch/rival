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
// `${storyId}:${userId}` set once a tagged user has been notified, so re-calling the tag
// notification endpoint for the same story can't notify them again. Expires after the story does.
export const storyTagNotifiedKey = (storyId, userId) => `rival:story-tag-notified:${storyId}:${userId}`;
