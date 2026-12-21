// Friends (app/lib/server/socialStore.js, app/components/social/*). No "use client": the server
// and the app share these.

// What members can share, in the order Settings lists them.
export const ACTIVITY_KINDS = ["workout", "run", "challenge", "badge", "pr"];

export const ACTIVITY_LABELS = {
  workout: { label: "Program workouts", hint: "Finished workouts, weeks and programs", icon: "💪" },
  run: { label: "Runs and sessions", hint: "Runs, rows, rides and training logs", icon: "🏃" },
  challenge: { label: "Challenge finishes and placements", hint: "Goals reached, results posted, top-3 places", icon: "🏁" },
  badge: { label: "Badges", hint: "Milestones and badges earned", icon: "🏅" },
  pr: { label: "Personal bests", hint: "New best results", icon: "⚡" },
};

export const PRIVACY_LEVELS = ["public", "friends", "private"];

export const PRIVACY_LABELS = {
  public: { label: "Public", hint: "Anyone can follow you and see what you share." },
  friends: { label: "Friends only", hint: "You approve each follower. Only they see what you share." },
  private: { label: "Private", hint: "Nobody sees your activity." },
};

export const DEFAULT_SOCIAL_SETTINGS = {
  privacy: "friends",
  share: { workout: true, run: true, challenge: true, badge: true, pr: true },
};

// The social_settings column for a kind.
export const shareKey = (kind) => ({ workout: "share_workouts", run: "share_runs", challenge: "share_challenges", badge: "share_badges", pr: "share_prs" })[kind];

// The migration members' features need (said to the trainer while it hasn't run).
export const SOCIAL_MIGRATION = "supabase/migrations/20270107000000_friends_feed_and_home_sports.sql";

// "2h", "3d", "Jan 4".
export function timeAgo(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const mins = Math.max(0, Math.round((now - t) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
