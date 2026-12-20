// Notification settings (supabase/migrations/20261216000000_notification_preferences.sql).
// No "use client", so the server (which decides what to send) and Settings share it.
//
// A member with no saved row gets every reminder: these are the defaults.
export const NOTIFICATION_PREFS_TABLE = "notification_preferences";

export const NOTIFICATION_PREF_DEFAULTS = {
  dailyChallengeReminder: true,
  challengeJoinReminder: true,
  challengeDisputeUpdates: true,
  pointsUpdates: true,
  videoDeletionNotices: true,
};

// Settings rows, in the order they're shown.
export const NOTIFICATION_PREF_OPTIONS = [
  {
    key: "dailyChallengeReminder",
    column: "daily_challenge_reminder",
    label: "Daily challenge reminder",
    description:
      "A reminder each day during a challenge you've joined, until you log a run or submit a result. Also reminds you to log a program workout you checked off today.",
  },
  {
    key: "challengeJoinReminder",
    column: "challenge_join_reminder",
    label: "Challenge join reminders",
    description: "A reminder 3 days before next week's or next month's challenges start (Running, plus HYROX and DEKA once they launch), if you haven't joined.",
  },
  {
    key: "challengeDisputeUpdates",
    column: "challenge_dispute_updates",
    label: "Disputes and judging",
    description:
      "When your result is under review, when you're picked to judge a result, and the outcome of a dispute you're part of.",
    // Added by 20261220000000_challenge_disputes.sql: until it's run the column doesn't exist, so
    // this setting is hidden and stays on.
    addedLater: true,
  },
  {
    key: "pointsUpdates",
    column: "points_updates",
    label: "Points updates",
    description: "Each time you earn points (finishing a challenge, a placement bonus, a program, judging), saved here so you can see it later.",
    // Added by 20261228000000_points_updates.sql (hidden and on until it's run).
    addedLater: true,
  },
  {
    key: "videoDeletionNotices",
    column: "video_deletion_notices",
    label: "Video deletion notices",
    description: "A reminder 7 days before one of your challenge videos is deleted, with a button to download it.",
    // Added by 20270103000000_deka_video_retention.sql (hidden and on until it's run).
    addedLater: true,
  },
];

// A database row (or null) -> { dailyChallengeReminder, challengeJoinReminder, ... }.
export function prefsFromRow(row) {
  const prefs = { ...NOTIFICATION_PREF_DEFAULTS };
  for (const { key, column } of NOTIFICATION_PREF_OPTIONS) {
    if (typeof row?.[column] === "boolean") prefs[key] = row[column];
  }
  return prefs;
}

// "That column doesn't exist" (a later migration hasn't been run yet).
export const isMissingColumnError = (error) => ["42703", "PGRST204"].includes(error?.code);

// Reads the member's row with every setting whose column exists. Settings added by later
// migrations are dropped newest first until the read works, so running one later migration but
// not another still shows (and saves) the one that was run.
//   read(columns) -> a Supabase query for those columns (.maybeSingle())
// Returns { data, error, options }: `options` are the settings whose columns exist.
export async function readNotificationPrefsRow(read) {
  let options = [...NOTIFICATION_PREF_OPTIONS];
  for (;;) {
    const { data, error } = await read(options.map((o) => o.column).join(", "));
    const later = options.filter((o) => o.addedLater);
    if (!isMissingColumnError(error) || later.length === 0) return { data, error, options };
    // The error names the missing column when it can; otherwise drop the newest later one.
    const named = later.find((o) => (error?.message || "").includes(o.column));
    const drop = named || later[later.length - 1];
    options = options.filter((o) => o !== drop);
  }
}

// PostgREST / Postgres codes for "that table doesn't exist" (the migration hasn't been run yet).
export const isMissingTableError = (error) => ["PGRST205", "42P01"].includes(error?.code);
