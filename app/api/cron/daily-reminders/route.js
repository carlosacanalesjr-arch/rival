import { timingSafeEqual } from "node:crypto";
import { getVerifiedUser } from "@/app/lib/server/auth";
import { serviceSupabase } from "@/app/lib/server/serviceSupabase";
import { sendDailyPushReminders } from "@/app/lib/server/pushStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Daily challenge push reminders (app/lib/server/pushStore.js). Called every hour by pg_cron
// (supabase/migrations/20270105000000_daily_push_reminders.sql) with the shared secret in the
// x-cron-secret header: the same secret as the video retention job (VIDEO_RETENTION_SECRET in
// Vercel, the Vault secret video_retention_secret). An admin can also call it.
// Without the VAPID keys it sends nothing and answers { configured: false }.
function fromCron(request) {
  const secret = process.env.VIDEO_RETENTION_SECRET || "";
  const sent = request.headers.get("x-cron-secret") || "";
  if (secret.length < 16 || sent.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(sent), Buffer.from(secret));
}

export async function POST(request) {
  if (!fromCron(request)) {
    const caller = await getVerifiedUser(request);
    if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    return Response.json(await sendDailyPushReminders(serviceSupabase()));
  } catch (err) {
    console.error("Daily push reminders failed", err);
    return Response.json({ error: "The reminder run failed. It will try again next hour." }, { status: 500 });
  }
}
