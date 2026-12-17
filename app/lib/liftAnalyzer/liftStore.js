"use client";

// Saved lifts ("Save to my lifts" and My lifts). Supabase table lift_analyses + private bucket
// lift-videos (supabase/migrations/20261229000000_lift_analyses.sql). Every function here works
// before that SQL has run: it reports { status: "unavailable" } instead of failing.

import { supabase } from "@/app/lib/supabase";
import { MAX_SAVED_VIDEO_MB } from "@/app/lib/liftAnalyzer/liftConfig";
import { summaryNumbers } from "@/app/lib/liftAnalyzer/metrics";

const TABLE = "lift_analyses";
const BUCKET = "lift-videos";
const COLUMNS = "id, lift_type, plate_diameter_cm, metrics, overlay, ai_tips, video_path, created_at";
const LIST_COLUMNS = "id, lift_type, metrics, ai_tips, video_path, created_at";

// A missing table/column/bucket (the SQL hasn't run). `status` 404 covers servers that answer a
// missing table without an error code.
const isMissing = (error, status) =>
  Boolean(error) &&
  (["PGRST205", "42P01", "42703", "PGRST204"].includes(error.code) ||
    /bucket not found/i.test(error.message || "") ||
    status === 404);

const VIDEO_TYPES = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

const rowToLift = (row) => ({
  id: row.id,
  liftType: row.lift_type,
  plateDiameterCm: row.plate_diameter_cm == null ? null : Number(row.plate_diameter_cm),
  metrics: row.metrics,
  overlay: row.overlay ?? null,
  aiTips: Array.isArray(row.ai_tips) ? row.ai_tips : null,
  videoPath: row.video_path,
  createdAt: row.created_at,
});

// Whether a video file can be stored with the lift (type and size).
export function canStoreVideo(file) {
  return Boolean(file && VIDEO_TYPES[file.type] && file.size <= MAX_SAVED_VIDEO_MB * 1024 * 1024);
}

// Saves a finished analysis. The video is uploaded only when it fits (otherwise numbers only).
// Returns { status: "ok", lift, videoSaved } | { status: "unavailable" } | { status: "error", message }.
export async function saveLift({ userId, file, result, overlay, plateDiameterCm, aiTips }) {
  const metrics = summaryNumbers(result);
  // The chart is drawn from the series, so keep it (it's small: one point per analyzed frame).
  const stored = { ...metrics, series: result.series, marks: result.marks };

  let videoPath = null;
  if (canStoreVideo(file)) {
    const path = `${userId}/${crypto.randomUUID()}.${VIDEO_TYPES[file.type]}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (isMissing(error)) return { status: "unavailable" };
    if (!error) videoPath = path;
    else console.error("Lift video upload failed", error);
  }

  const { data, error, status } = await supabase
    .from(TABLE)
    .insert({
      user_id: userId,
      lift_type: result.liftType,
      plate_diameter_cm: plateDiameterCm,
      metrics: stored,
      overlay,
      ai_tips: aiTips?.length ? aiTips : null,
      video_path: videoPath,
    })
    .select(COLUMNS)
    .single();

  if (error) {
    if (videoPath) supabase.storage.from(BUCKET).remove([videoPath]).catch(() => {});
    if (isMissing(error, status)) return { status: "unavailable" };
    console.error("Saving the lift failed", error);
    return { status: "error", message: "Couldn't save this lift. Try again." };
  }
  return { status: "ok", lift: rowToLift(data), videoSaved: Boolean(videoPath) || !file };
}

// Adds AI tips to a lift that's already saved.
export async function saveLiftTips(id, tips) {
  const { error } = await supabase.from(TABLE).update({ ai_tips: tips }).eq("id", id);
  if (error) console.error("Saving the tips failed", error);
  return !error;
}

// The member's saved lifts, newest first (without the overlay, which only the detail view needs).
export async function listLifts() {
  const { data, error, status } = await supabase
    .from(TABLE)
    .select(LIST_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(100);
  if (isMissing(error, status)) return { status: "unavailable", lifts: [] };
  if (error) return { status: "error", lifts: [] };
  return { status: "ok", lifts: (data || []).map(rowToLift) };
}

export async function getLift(id) {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq("id", id).maybeSingle();
  if (error || !data) return null;
  return rowToLift(data);
}

// A short-lived link to play a saved video (the bucket is private).
export async function liftVideoUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export async function deleteLift(lift) {
  const { error } = await supabase.from(TABLE).delete().eq("id", lift.id);
  if (error) return false;
  if (lift.videoPath) supabase.storage.from(BUCKET).remove([lift.videoPath]).catch(() => {});
  return true;
}
