// Notification settings (supabase/migrations/20261216000000_notification_preferences.sql).
// No "use client", so the server (which decides what to send) and Settings share it.
//
// A member with no saved row gets every reminder: these are the defaults.
export const NOTIFICATION_PREFS_TABLE = "notification_preferences";

export const NOTIFICATION_PREF_DEFAULTS = {
  dailyChallengeReminder: true,
  challengeJoinReminder: true,
  challengeDisputeUpdates: true,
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
];

// A database row (or null) -> { dailyChallengeReminder, challengeJoinReminder }.
export function prefsFromRow(row) {
  const prefs = { ...NOTIFICATION_PREF_DEFAULTS };
  for (const { key, column } of NOTIFICATION_PREF_OPTIONS) {
    if (typeof row?.[column] === "boolean") prefs[key] = row[column];
  }
  return prefs;
}

export const NOTIFICATION_PREF_COLUMNS = NOTIFICATION_PREF_OPTIONS.map((o) => o.column).join(", ");
// The columns the table was created with (before any later migration).
export const NOTIFICATION_PREF_BASE_COLUMNS = NOTIFICATION_PREF_OPTIONS.filter((o) => !o.addedLater)
  .map((o) => o.column)
  .join(", ");

// "That column doesn't exist" (a later migration hasn't been run yet).
export const isMissingColumnError = (error) => ["42703", "PGRST204"].includes(error?.code);

// PostgREST / Postgres codes for "that table doesn't exist" (the migration hasn't been run yet).
export const isMissingTableError = (error) => ["PGRST205", "42P01"].includes(error?.code);
