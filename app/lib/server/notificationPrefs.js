// Server-only. Reads a member's notification settings (app/lib/notificationPrefs.js) as that
// member, so row-level security applies. Imported only from app/api/** route handlers.
import { getUserSupabase } from "@/app/lib/server/auth";
import {
  NOTIFICATION_PREFS_TABLE,
  NOTIFICATION_PREF_DEFAULTS,
  isMissingTableError,
  prefsFromRow,
  readNotificationPrefsRow,
} from "@/app/lib/notificationPrefs";

// The member's settings, or null when they couldn't be read. Callers send no reminders on null,
// so a hiccup can never send a reminder the member turned off. Before the migration is run the
// table doesn't exist and nobody can have turned anything off, so that reads as the defaults.
export async function getNotificationPrefs(request, userId) {
  try {
    const supabase = getUserSupabase(request);
    const read = (columns) => supabase.from(NOTIFICATION_PREFS_TABLE).select(columns).eq("user_id", userId).maybeSingle();
    // A later column isn't there yet (its migration hasn't run): that setting keeps its default.
    const { data, error } = await readNotificationPrefsRow(read);
    if (error) {
      if (isMissingTableError(error)) return { ...NOTIFICATION_PREF_DEFAULTS };
      throw error;
    }
    return prefsFromRow(data);
  } catch (err) {
    console.error("Couldn't read notification settings; sending no reminders this time", err);
    return null;
  }
}
