// Server-only. Web push for the 100-day daily challenges (app/lib/hundredDays.js).
//
// - Devices: a member turns on notifications in Settings (PushNotificationsGuide.js) or after
//   joining a daily challenge (PushPrompt.js). The browser's subscription is saved here, in Redis:
//   PUSH_SUBSCRIPTIONS_KEY, userId -> [{ endpoint, keys, addedAt }] (up to MAX_DEVICES).
// - Sending: the cron route (app/api/cron/daily-reminders) runs every hour. From each of
//   PUSH_REMINDER_HOURS (Central: an afternoon and an evening one), a member whose goal for today
//   isn't done in a daily challenge gets one push for that slot, once a day. Members who turned
//   off "Daily challenge reminders" (Settings → Notifications) get none.
// - Keys: VAPID keys in Vercel environment variables, never in the code or repo:
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (mailto: or https: URL).
//   Without them, push is "not configured": nothing is sent, and the app says so instead of
//   crashing. Make a pair with: npx web-push generate-vapid-keys
import * as webpush from "web-push";
import { getRedis, PARTICIPANTS_KEY } from "@/app/lib/kv";
import { DAILY_CHALLENGES, PUSH_REMINDER_HOURS, centralHour, centralToday, dueLine, dueToday } from "@/app/lib/hundredDays";
import {
  NOTIFICATION_PREFS_TABLE,
  NOTIFICATION_PREF_DEFAULTS,
  isMissingTableError,
  prefsFromRow,
  readNotificationPrefsRow,
} from "@/app/lib/notificationPrefs";

export const PUSH_SUBSCRIPTIONS_KEY = "rival:push-subscriptions";
// userId -> { date, slots: [hour, ...] }: the reminder slots already sent today (Central).
export const PUSH_SENT_KEY = "rival:daily-push-sent";
const MAX_DEVICES = 5;

export function pushConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

let vapidSet = false;
function setVapid() {
  if (vapidSet) return true;
  if (!pushConfigured()) return false;
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:support@example.com", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
    vapidSet = true;
  } catch (err) {
    console.error("The VAPID keys in the environment aren't valid; push is off", err);
    return false;
  }
  return true;
}

// A browser PushSubscription (as JSON), checked: an https endpoint and its two keys.
export function cleanSubscription(sub) {
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000) return null;
  if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint, keys: { p256dh, auth } };
}

export async function getSubscriptions(userId) {
  const list = await getRedis().hget(PUSH_SUBSCRIPTIONS_KEY, userId);
  return Array.isArray(list) ? list : [];
}

async function saveSubscriptions(userId, list) {
  if (list.length) await getRedis().hset(PUSH_SUBSCRIPTIONS_KEY, { [userId]: list });
  else await getRedis().hdel(PUSH_SUBSCRIPTIONS_KEY, userId);
}

export async function addSubscription(userId, sub) {
  const others = (await getSubscriptions(userId)).filter((s) => s.endpoint !== sub.endpoint);
  // Newest last; the oldest device drops off past MAX_DEVICES.
  await saveSubscriptions(userId, [...others, { ...sub, addedAt: new Date().toISOString() }].slice(-MAX_DEVICES));
}

export async function removeSubscription(userId, endpoint) {
  const list = await getSubscriptions(userId);
  await saveSubscriptions(
    userId,
    list.filter((s) => s.endpoint !== endpoint)
  );
}

// Sends one notification to each of the member's devices. Devices the push service says are gone
// (404/410) are removed. Returns how many it reached.
export async function sendPush(userId, payload) {
  if (!setVapid()) return 0;
  const list = await getSubscriptions(userId);
  let sent = 0;
  const gone = [];
  for (const sub of list) {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), { TTL: 60 * 60 * 4 });
      sent += 1;
    } catch (err) {
      if (err?.statusCode === 404 || err?.statusCode === 410) gone.push(sub.endpoint);
      else console.error("Push send failed", err?.statusCode || err);
    }
  }
  if (gone.length) await saveSubscriptions(userId, list.filter((s) => !gone.includes(s.endpoint)));
  return sent;
}

// The member's "Daily challenge reminders" setting, read with the service role. Null when it
// couldn't be read (then nothing is sent). Before the notifications migration is run nobody can
// have turned it off, so that reads as on.
async function dailyRemindersOn(supabase, userId) {
  try {
    const read = (columns) => supabase.from(NOTIFICATION_PREFS_TABLE).select(columns).eq("user_id", userId).maybeSingle();
    const { data, error } = await readNotificationPrefsRow(read);
    if (error) {
      if (isMissingTableError(error)) return NOTIFICATION_PREF_DEFAULTS.dailyChallengeReminder;
      throw error;
    }
    return prefsFromRow(data).dailyChallengeReminder;
  } catch (err) {
    console.error("Couldn't read notification settings; no push for this member this time", err);
    return null;
  }
}

// The slot due now: the latest of PUSH_REMINDER_HOURS that has started (Central), or null before
// the first. A missed afternoon run isn't sent once the evening slot has started.
export function currentSlot(now = Date.now()) {
  const hour = centralHour(now);
  return [...PUSH_REMINDER_HOURS].sort((a, b) => b - a).find((h) => hour >= h) ?? null;
}

export function reminderPayload(due) {
  const lines = due.map(dueLine);
  return {
    title: due.length === 1 ? `Day ${due[0].day} of 100 · ${due[0].title}` : "Today's daily challenges",
    body: `${lines.join("\n")}\nFinish today's set.`,
    url: due.length === 1 ? `/challenges/${due[0].id}?submit=1` : "/challenges",
    tag: "daily-challenge-reminder",
  };
}

// The hourly run: sends the slot's reminder to every member with a device whose goal isn't done.
export async function sendDailyPushReminders(supabase, now = Date.now()) {
  if (!pushConfigured()) return { configured: false, sent: 0 };
  // The member's setting can't be checked without the service role: send nothing rather than
  // remind someone who turned reminders off.
  if (!supabase) return { configured: false, error: "Set SUPABASE_SERVICE_ROLE_KEY so reminder settings can be checked.", sent: 0 };
  const slot = currentSlot(now);
  if (slot == null) return { configured: true, slot: null, sent: 0 };
  const today = centralToday(now);
  const redis = getRedis();
  const userIds = (await redis.hkeys(PUSH_SUBSCRIPTIONS_KEY)) || [];
  let sent = 0;
  let checked = 0;
  for (const userId of userIds) {
    const record = (await redis.hget(PUSH_SENT_KEY, userId)) || null;
    const slots = record?.date === today ? record.slots || [] : [];
    if (slots.includes(slot)) continue;
    const participations = (await Promise.all(DAILY_CHALLENGES.map((d) => redis.hget(PARTICIPANTS_KEY, `${d.id}:${userId}`)))).filter(Boolean);
    if (participations.length === 0) continue;
    checked += 1;
    const due = dueToday(participations, now);
    if (due.length === 0) continue;
    const on = await dailyRemindersOn(supabase, userId);
    if (!on) continue;
    // Claim the slot first, so an overlapping run can't send it twice.
    await redis.hset(PUSH_SENT_KEY, { [userId]: { date: today, slots: [...slots, slot] } });
    if ((await sendPush(userId, reminderPayload(due))) > 0) sent += 1;
  }
  return { configured: true, slot, checked, sent };
}
