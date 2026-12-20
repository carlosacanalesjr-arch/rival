"use client";

// Client side of Strength challenges (app/lib/strengthChallenges.js): training plans (read by
// everyone, edited at /admin/strength) and competitive result videos (uploaded straight to Supabase
// Storage as the member). Both need supabase/migrations/20261217000000_strength_challenges.sql;
// before it's run, plans fall back to the defaults in strengthChallenges.js and uploads explain
// that videos aren't set up yet.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/app/lib/supabase";
import { authFetch } from "@/app/lib/authFetch";
import { isMissingTableError } from "@/app/lib/notificationPrefs";
import { MAX_VIDEO_BYTES, MAX_VIDEO_MB, MAX_VIDEO_SECONDS, VIDEO_BUCKET, VIDEO_TYPES } from "@/app/lib/strengthChallenges";
import { canCompressVideo, compressChallengeVideo } from "@/app/lib/videoCompression";

// When the browser can compress (app/lib/videoCompression.js), a bigger original is allowed: it's
// shrunk to ~720p before upload, and the upload itself still has to fit MAX_VIDEO_MB.
const MAX_ORIGINAL_MB = 400;

const PLANS_TABLE = "strength_challenge_plans";
const MAX_FIELD = 60;

const cleanStep = (s) => ({
  name: String(s?.name ?? "").trim().slice(0, 120),
  sets: String(s?.sets ?? "").trim().slice(0, MAX_FIELD),
  reps: String(s?.reps ?? "").trim().slice(0, MAX_FIELD),
  rest: String(s?.rest ?? "").trim().slice(0, MAX_FIELD),
});

function planFromRow(row, fallback) {
  if (!row) return { ...fallback, custom: false };
  return {
    steps: Array.isArray(row.steps) ? row.steps.map(cleanStep) : fallback.steps,
    notes: row.notes ?? "",
    custom: true,
    updatedAt: row.updated_at,
  };
}

// The plan for one training challenge: the saved one, or the default from the code.
// Returns { plan, loading, missingTable }.
export function useStrengthPlan(challenge) {
  const fallback = challenge?.plan || { steps: [], notes: "" };
  const [state, setState] = useState({ row: null, loading: true, missingTable: false });
  const id = challenge?.id;

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    supabase
      .from(PLANS_TABLE)
      .select("steps, notes, updated_at")
      .eq("challenge_id", id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error && !isMissingTableError(error)) console.error("Couldn't load the plan", error);
        setState({ row: error ? null : data, loading: false, missingTable: isMissingTableError(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return { plan: planFromRow(state.row, fallback), loading: state.loading, missingTable: state.missingTable };
}

// Every saved plan, for the admin editor: Map(challengeId -> plan row). `missingTable` when the
// migration hasn't been run.
export function useAllStrengthPlans() {
  const [state, setState] = useState({ rows: new Map(), loading: true, missingTable: false, error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from(PLANS_TABLE)
      .select("challenge_id, steps, notes, updated_at")
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setState({
            rows: new Map(),
            loading: false,
            missingTable: isMissingTableError(error),
            error: isMissingTableError(error) ? null : "Couldn't load saved plans.",
          });
          return;
        }
        setState({ rows: new Map(data.map((r) => [r.challenge_id, r])), loading: false, missingTable: false, error: null });
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, planFor: (challenge) => planFromRow(state.rows.get(challenge.id), challenge.plan), reload };
}

// Trainer only (the database checks): save or reset one plan. Returns { ok, error }.
export async function saveStrengthPlan(challengeId, { steps, notes }, email) {
  const { error } = await supabase.from(PLANS_TABLE).upsert({
    challenge_id: challengeId,
    steps: steps.map(cleanStep).filter((s) => s.name),
    notes: notes?.trim().slice(0, 1000) || null,
    updated_at: new Date().toISOString(),
    updated_by: email || null,
  });
  if (error) {
    console.error(error);
    return { ok: false, error: isMissingTableError(error) ? "Run the Strength SQL first (see the PR)." : "Couldn't save. Try again." };
  }
  return { ok: true };
}

export async function resetStrengthPlan(challengeId) {
  const { error } = await supabase.from(PLANS_TABLE).delete().eq("challenge_id", challengeId);
  if (error) {
    console.error(error);
    return { ok: false, error: "Couldn't reset. Try again." };
  }
  return { ok: true };
}

// --- videos -----------------------------------------------------------------------------------

// Reads a video file's length in seconds (rejects if the browser can't read it).
export function readVideoDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    const done = (fn) => {
      URL.revokeObjectURL(url);
      fn();
    };
    video.onloadedmetadata = () => done(() => (Number.isFinite(video.duration) ? resolve(video.duration) : reject(new Error("no duration"))));
    video.onerror = () => done(() => reject(new Error("unreadable")));
    video.src = url;
  });
}

// Checks a picked file against the rules. Returns { seconds } or { error }.
// `maxSeconds`: a custom challenge's own limit (Admin > Challenges), at most MAX_VIDEO_SECONDS.
export async function checkVideoFile(file, maxSeconds = MAX_VIDEO_SECONDS) {
  const limit = Math.min(MAX_VIDEO_SECONDS, maxSeconds || MAX_VIDEO_SECONDS);
  if (!VIDEO_TYPES[file.type]) return { error: "Choose an MP4, MOV or WebM video." };
  const maxBytes = canCompressVideo() ? MAX_ORIGINAL_MB * 1024 * 1024 : MAX_VIDEO_BYTES;
  if (file.size > maxBytes) {
    if (maxBytes > MAX_VIDEO_BYTES) return { error: `That video is ${Math.ceil(file.size / 1024 / 1024)} MB. Trim it or film in 1080p or 720p.` };
    return { error: `That video is ${Math.ceil(file.size / 1024 / 1024)} MB. The limit is ${MAX_VIDEO_MB} MB: film in 1080p or 720p, or trim it.` };
  }
  let seconds;
  try {
    seconds = await readVideoDuration(file);
  } catch {
    return { error: "Couldn't read that video. Try another one." };
  }
  if (seconds > limit + 0.5) {
    return { error: `That video is ${Math.round(seconds)} seconds. The limit is ${limit} seconds: trim it and try again.` };
  }
  return { seconds };
}

// Uploads to `<user id>/<challenge id>/<random>.<ext>`. Returns { path } or { error }.
// The video is compressed first (about 720p) when the browser can; `onStage("compressing", 0..1)`
// then `onStage("uploading")` report progress.
export async function uploadChallengeVideo(userId, challengeId, original, { onStage } = {}) {
  onStage?.("compressing", 0);
  const { file } = await compressChallengeVideo(original, { onProgress: (p) => onStage?.("compressing", p) });
  onStage?.("uploading");
  if (file.size > MAX_VIDEO_BYTES) {
    return { error: `That video is still over ${MAX_VIDEO_MB} MB after compressing. Trim it or film in 720p.` };
  }
  const path = `${userId}/${challengeId}/${crypto.randomUUID()}.${VIDEO_TYPES[file.type]}`;
  const { error } = await supabase.storage
    .from(VIDEO_BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: "3600", upsert: false });
  if (error) {
    console.error(error);
    if (/bucket not found/i.test(error.message || "")) return { error: "Video uploads aren't set up yet. Try again later." };
    if (/maximum allowed size|too large|payload/i.test(error.message || "")) return { error: `That video is over ${MAX_VIDEO_MB} MB.` };
    return { error: "Couldn't upload your video. Check your connection and try again." };
  }
  return { path };
}

// Removes an uploaded video that was never submitted (best effort).
export function discardChallengeVideo(path) {
  if (path) supabase.storage.from(VIDEO_BUCKET).remove([path]).catch(() => {});
}

// --- admin review queue -----------------------------------------------------------------------

export function useStrengthReviews() {
  const [state, setState] = useState({ items: [], loading: true, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    authFetch("/api/admin/strength-reviews")
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) setState({ items: [], loading: false, error: data?.error || "Couldn't load the review queue." });
        else setState({ items: data, loading: false, error: null });
      })
      .catch(() => !cancelled && setState({ items: [], loading: false, error: "Couldn't load the review queue." }));
    return () => {
      cancelled = true;
    };
  }, [version]);

  const decide = async (item, decision) => {
    try {
      const res = await authFetch("/api/admin/strength-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: item.challengeId, userId: item.userId, decision }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || "Couldn't save that. Try again." };
      setVersion((v) => v + 1);
      return { ok: true };
    } catch {
      return { ok: false, error: "Couldn't save that. Check your connection." };
    }
  };

  return { ...state, decide, reload: () => setVersion((v) => v + 1) };
}
