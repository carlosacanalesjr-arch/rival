// Challenge disputes and judging: settings and the rules both the server and the app use. No
// "use client": the server (which enforces everything, app/lib/server/disputeStore.js) and the app
// share it.
//
// How it works (every challenge with a leaderboard: Running goals and competitive Strength, never
// Strength training challenges):
//   1. When a challenge ends, its placement points stay pending for DISPUTE_WINDOW_HOURS. In that
//      window any member who finished it can dispute one other member's result, once per challenge,
//      with a short reason. A result already under review can't be disputed again.
//   2. JUDGE_COUNT random members who finished the challenge (never the requester or the accused)
//      judge it. They see the evidence (run photos or video) and the reason, not who filed it, and
//      vote "Valid" or "Not valid". A judge who hasn't voted after JUDGE_VOTE_HOURS is replaced by
//      another random finisher. The first majority decides. Each vote earns JUDGE_REWARD_POINTS.
//      Too few finishers to judge it: it goes straight to the admin queue.
//   3. Either side can appeal within APPEAL_WINDOW_HOURS of the vote. Appeals go to the admin queue
//      (/admin/disputes, DISPUTE_ADMIN_EMAILS only); the admin's decision is final.
//   4. When the outcome is final: upheld → the accused's result is removed, they lose every point
//      from the challenge plus the usual 1-point invalid penalty, and the leaderboard re-ranks.
//      Rejected → the requester loses DISPUTE_STAKE_POINTS. (While an upheld vote can still be
//      appealed, the result is hidden from the leaderboard but nothing is taken yet.)
//   5. A challenge's placement points are paid only once its window has closed and none of its
//      disputes or appeals are still open.
// Notifications (accused: "under review", judges: "you've been selected", both sides: the outcome)
// follow the member's "Disputes and judging" setting in Settings → Notifications.

// ---------------------------------------------------------------------------------------------
// SETTINGS
// ---------------------------------------------------------------------------------------------
export const DISPUTE_WINDOW_HOURS = 48; // after a challenge ends: when disputes can be filed
export const JUDGE_VOTE_HOURS = 48; // each judge's time to vote before being replaced
export const APPEAL_WINDOW_HOURS = 48; // after the vote: when either side can appeal
export const DISPUTE_STAKE_POINTS = 3; // the requester loses this if the dispute is rejected
export const JUDGE_COUNT = 3; // judges per dispute (odd, so there's always a majority)
export const JUDGE_REWARD_POINTS = 1; // per vote cast
export const MAX_REASON_LENGTH = 300;
// ---------------------------------------------------------------------------------------------

export const HOUR_MS = 60 * 60 * 1000;
export const MAJORITY = Math.floor(JUDGE_COUNT / 2) + 1;

// Votes on the accused's result.
export const VOTE_VALID = "valid"; // the result stands → dispute rejected
export const VOTE_NOT_VALID = "not_valid"; // the result is invalid → dispute upheld
export const UPHELD = "upheld";
export const REJECTED = "rejected";

// Statuses:
//   judging   judges are voting
//   decided   the judges decided; either side can appeal until appealDeadline
//   admin     waiting for the admin (appealed, or not enough judges)
//   closed    final; outcome applied
export const OPEN_STATUSES = new Set(["judging", "decided", "admin"]);

// When a challenge's dispute window closes (ms), or null for challenges without one.
export function disputeWindowClosesAt(challenge, endsAt) {
  if (!challenge || challenge.kind === "strength-training" || !Number.isFinite(endsAt)) return null;
  // Custom challenges with disputes turned off (Admin > Challenges): places pay when it ends.
  if (challenge.custom && !challenge.disputesEnabled) return null;
  return endsAt + DISPUTE_WINDOW_HOURS * HOUR_MS;
}

export const outcomeLabel = (outcome) => (outcome === UPHELD ? "upheld" : "rejected");
