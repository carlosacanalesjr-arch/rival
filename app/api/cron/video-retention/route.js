import { timingSafeEqual } from "node:crypto";
import { getVerifiedUser } from "@/app/lib/server/auth";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { finalizeEndedChallenges } from "@/app/lib/server/challengeStore";
import { processDisputes } from "@/app/lib/server/disputeStore";
import { runVideoRetention } from "@/app/lib/server/videoRetentionStore";
import { serviceSupabase } from "@/app/lib/server/serviceSupabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The video retention job (app/lib/server/videoRetentionStore.js). Called every hour by pg_cron
// (supabase/migrations/20270103000000_deka_video_retention.sql) with the shared secret in the
// x-cron-secret header: VIDEO_RETENTION_SECRET in Vercel, the same value as the Vault secret
// video_retention_secret. The admin can also run it from /admin/storage.
// Needs SUPABASE_SERVICE_ROLE_KEY to delete files; without it, it answers 503 and deletes nothing.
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
  const supabase = serviceSupabase();
  if (!supabase) {
    return Response.json({ error: "Set SUPABASE_SERVICE_ROLE_KEY in Vercel so the job can delete videos.", configured: false }, { status: 503 });
  }
  await loadChallengeDefinitions();
  // Same order as the app's state call: close disputes, then finalize what's ready.
  await processDisputes();
  await finalizeEndedChallenges();
  try {
    return Response.json(await runVideoRetention(supabase));
  } catch (err) {
    console.error("Video retention run failed", err);
    return Response.json({ error: "The retention run failed. It will try again next hour." }, { status: 500 });
  }
}
