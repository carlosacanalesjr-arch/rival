import { getRedis, RESULT_PHOTOS_KEY } from "@/app/lib/kv";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getLastRetentionRun, getRetentionDays, setRetentionDays } from "@/app/lib/server/videoRetentionStore";
import { MAX_VIDEO_RETENTION_DAYS, MIN_VIDEO_RETENTION_DAYS } from "@/app/lib/videoRetention";

export const dynamic = "force-dynamic";

// /admin/storage. Admin (trainer) accounts only.
// GET   storage used: per bucket and type (admin_storage_usage(), from
//       supabase/migrations/20270103000000_deka_video_retention.sql; null before it's run), the
//       challenge proof photos kept in Redis, the video retention setting and the job's last run.
// POST  { retentionDays }  change the retention setting.

const MISSING_FN = new Set(["PGRST202", "42883", "PGRST205", "42P01"]);

// Proof photos (results, runs, logs) are data URLs in Redis: count them and add up their length.
async function redisPhotoUsage() {
  const redis = getRedis();
  const fields = (await redis.hkeys(RESULT_PHOTOS_KEY)) || [];
  let bytes = 0;
  for (let i = 0; i < fields.length; i += 200) {
    const p = redis.pipeline();
    for (const f of fields.slice(i, i + 200)) p.hstrlen(RESULT_PHOTOS_KEY, f);
    for (const n of await p.exec()) bytes += Number(n) || 0;
  }
  return { files: fields.length, bytes };
}

export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const [usage, redisPhotos, retentionDays, lastRun] = await Promise.all([
    getUserSupabase(request).rpc("admin_storage_usage"),
    redisPhotoUsage().catch((err) => {
      console.error("Couldn't add up proof photos", err);
      return null;
    }),
    getRetentionDays(),
    getLastRetentionRun(),
  ]);
  let buckets = null;
  let migrationNeeded = false;
  if (usage.error) {
    if (MISSING_FN.has(usage.error.code)) migrationNeeded = true;
    else console.error("Couldn't read storage usage", usage.error);
  } else {
    buckets = (usage.data || []).map((r) => ({ bucket: r.bucket_id, kind: r.kind, files: Number(r.files) || 0, bytes: Number(r.bytes) || 0 }));
  }
  return Response.json({
    buckets,
    migrationNeeded,
    redisPhotos,
    retention: {
      days: retentionDays,
      min: MIN_VIDEO_RETENTION_DAYS,
      max: MAX_VIDEO_RETENTION_DAYS,
      lastRun,
      // What the hourly job needs in Vercel (never the values).
      serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      cronSecretConfigured: (process.env.VIDEO_RETENTION_SECRET || "").length >= 16,
    },
  });
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => null)) || {};
  const days = await setRetentionDays(body.retentionDays);
  if (days == null) {
    return Response.json({ error: `Enter a number of days from ${MIN_VIDEO_RETENTION_DAYS} to ${MAX_VIDEO_RETENTION_DAYS}.` }, { status: 400 });
  }
  return Response.json({ ok: true, days });
}
