// Notification settings (supabase/migrations/20261216000000_notification_preferences.sql).
// No "use client", so the server (which decides what to send) and Settings share it.
//
// A member with no saved row gets every reminder: these are the defaults.
export const NOTIFICATION_PREFS_TABLE = "notification_preferences";

export const NOTIFICATION_PREF_DEFAULTS = {
  dailyChallengeReminder: true,
  challengeJoinReminder: true,
};

// Settings rows, in the order they're shown.
export const NOTIFICATION_PREF_OPTIONS = [
  {
    key: "dailyChallengeReminder",
    column: "daily_challenge_reminder",
    label: "Daily challenge reminder",
    description:
      "A reminder each day during a challenge you've joined, until you log a run or submit a result. Also a nudge when you finish a program workout but haven't logged it to your challenge.",
  },
  {
    key: "challengeJoinReminder",
    column: "challenge_join_reminder",
    label: "Challenge join reminders",
    description: "A reminder 3 days before next week's or next month's Running challenges start, if you haven't joined.",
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

// PostgREST / Postgres codes for "that table doesn't exist" (the migration hasn't been run yet).
export const isMissingTableError = (error) => ["PGRST205", "42P01"].includes(error?.code);
