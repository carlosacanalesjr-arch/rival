"use client";

import { useEffect, useSyncExternalStore } from "react";
import { uploadToStorage } from "@/app/lib/imageUpload";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/app/lib/AuthContext";
import { ImageCropError, readCrop } from "@/app/lib/imageCrop";

// Pilates class content and media, stored in Supabase so every member sees what the trainer
// enters in /admin (supabase/migrations/20261210000000_pilates_content.sql).
//
// The rest of the app's content still lives in localStorage. ExerciseContentContext and
// MediaContext send any Pilates key here instead (see isPilatesContentKey / isPilatesMediaKey),
// so the same editors and components (ImageSlot, VideoLinkField, ExerciseGroup, the admin
// exercise editor) work unchanged.
//
// Everything is loaded once (it's small: one row per class plus media links) and kept in memory.
// Edits update the screen straight away and are saved in the background; if a save fails, the
// trainer is told and the content is reloaded from Supabase.
//
// Row-level security decides who gets rows back: the trainer, and members with a running trial
// or active subscription. Saving is trainer-only.

const BUCKET = "pilates-media";

export function isPilatesContentKey(key) {
  return typeof key === "string" && key.startsWith("pilates:");
}

export function isPilatesMediaKey(key) {
  return (
    typeof key === "string" &&
    (/^pilates-[a-z-]+:/.test(key) || key.startsWith("exercise:pilates:") || key === "program-hero:pilates")
  );
}

// ---- Store ----------------------------------------------------------------------------------
const SERVER_STATE = { status: "idle", userId: null, content: {}, media: {}, error: null };
let state = SERVER_STATE;
const listeners = new Set();

function update(patch) {
  state = { ...state, ...patch };
  listeners.forEach((cb) => cb());
}
function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const getSnapshot = () => state;
const getServerSnapshot = () => SERVER_STATE;

export function usePilatesStoreState() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

function parseClassKey(key) {
  const [, classType, n] = key.split(":");
  return { class_type: classType, class_number: Number(n) };
}

// image_original_url / image_crop (kept to re-crop an image later) come with
// 20261227000000_image_crops.sql. Until it's run, images save and show as before, just without them.
let cropColumns = true;
const isMissingColumn = (error) => ["42703", "PGRST204"].includes(error?.code) || /image_(original_url|crop)/.test(error?.message || "");

async function loadMediaRows() {
  if (cropColumns) {
    const res = await supabase.from("pilates_media").select("media_key, image_url, video_url, image_original_url, image_crop");
    if (!res.error || !isMissingColumn(res.error)) return res;
    cropColumns = false;
  }
  return supabase.from("pilates_media").select("media_key, image_url, video_url");
}

let loadToken = 0;
export async function loadPilatesContent(userId, { force = false } = {}) {
  if (!userId) return;
  if (!force && state.userId === userId && (state.status === "loading" || state.status === "ready")) return;
  const token = ++loadToken;
  update({ status: "loading", userId, error: null });

  const [contentRes, mediaRes] = await Promise.all([
    supabase.from("pilates_class_content").select("class_type, class_number, content"),
    loadMediaRows(),
  ]);
  if (token !== loadToken) return; // a newer load started

  if (contentRes.error || mediaRes.error) {
    console.error("Couldn't load Pilates content", contentRes.error || mediaRes.error);
    update({ status: "error", error: "We couldn't load the Pilates classes." });
    return;
  }

  const content = {};
  for (const row of contentRes.data) content[`pilates:${row.class_type}:${row.class_number}`] = row.content;
  const media = {};
  for (const row of mediaRes.data) {
    const entry = {};
    if (row.image_url) entry.imageUrl = row.image_url;
    if (row.video_url) entry.videoUrl = row.video_url;
    if (row.image_url && row.image_original_url) entry.originalUrl = row.image_original_url;
    if (row.image_url && readCrop(row.image_crop)) entry.crop = readCrop(row.image_crop);
    media[row.media_key] = entry;
  }
  update({ status: "ready", content, media });
}

// Loads the content for the signed-in user when `enabled`, and says whether it's ready.
export function usePilatesContent(enabled = true) {
  const { user } = useAuth();
  const userId = user?.id || null;
  const snap = usePilatesStoreState();

  useEffect(() => {
    if (enabled && userId) loadPilatesContent(userId);
  }, [enabled, userId]);

  const mine = snap.userId === userId;
  return {
    ready: mine && snap.status === "ready",
    error: mine && snap.status === "error" ? snap.error : null,
    retry: () => loadPilatesContent(userId, { force: true }),
  };
}

// ---- Saving (trainer only; the database rejects anyone else) --------------------------------
function saveFailed(what, error) {
  console.error(`Couldn't save Pilates ${what}`, error);
  window.alert(`Couldn't save the ${what}. Your last change was undone. Please try again.`);
  if (state.userId) loadPilatesContent(state.userId, { force: true });
}

// Edits made before the content has loaded would be based on placeholders and could overwrite
// real content, so they're refused. (The screens don't show editors until it's loaded.)
function canSave() {
  if (state.status === "ready") return true;
  window.alert("Pilates content is still loading. Try again in a moment.");
  return false;
}

export async function saveClassContent(key, entry) {
  if (!canSave()) return;
  update({ content: { ...state.content, [key]: entry } });
  const { error } = await supabase
    .from("pilates_class_content")
    .upsert({ ...parseClassKey(key), content: entry }, { onConflict: "class_type,class_number" });
  if (error) saveFailed("class", error);
}

export async function deleteClassContent(key) {
  if (!canSave() || !(key in state.content)) return;
  const next = { ...state.content };
  delete next[key];
  update({ content: next });
  const { class_type, class_number } = parseClassKey(key);
  const { error } = await supabase
    .from("pilates_class_content")
    .delete()
    .eq("class_type", class_type)
    .eq("class_number", class_number);
  if (error) saveFailed("class", error);
}

// Path of a file in our bucket from its public URL, or null if it isn't one of ours.
function storagePath(url) {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = typeof url === "string" ? url.indexOf(marker) : -1;
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}

async function saveMediaEntry(key, entry) {
  const previous = state.media[key];
  const next = { ...state.media };
  const empty = !entry.imageUrl && !entry.videoUrl;
  if (empty) delete next[key];
  else next[key] = entry;
  update({ media: next });

  const row = { media_key: key, image_url: entry.imageUrl || null, video_url: entry.videoUrl || null };
  const withCrop = { ...row, image_original_url: entry.imageUrl ? entry.originalUrl || null : null, image_crop: entry.imageUrl ? entry.crop || null : null };
  let { error } = empty
    ? await supabase.from("pilates_media").delete().eq("media_key", key)
    : await supabase.from("pilates_media").upsert(cropColumns ? withCrop : row);
  if (error && !empty && cropColumns && isMissingColumn(error)) {
    cropColumns = false;
    ({ error } = await supabase.from("pilates_media").upsert(row));
  }
  if (error) {
    saveFailed(entry.videoUrl !== previous?.videoUrl ? "video link" : "image", error);
    return false;
  }

  // Tidy up replaced or removed image files. Best effort: a leftover file only costs storage.
  const stale = [];
  if (previous?.imageUrl !== entry.imageUrl) stale.push(storagePath(previous?.imageUrl));
  if (previous?.originalUrl && previous.originalUrl !== entry.originalUrl) stale.push(storagePath(previous.originalUrl));
  const paths = stale.filter(Boolean);
  if (paths.length) supabase.storage.from(BUCKET).remove(paths).catch(() => {});
  return true;
}

export function setPilatesMediaField(key, field, value) {
  if (!canSave()) return;
  return saveMediaEntry(key, { ...state.media[key], [field]: value });
}

export function clearPilatesMediaField(key, field) {
  if (!canSave() || !state.media[key] || !(field in state.media[key])) return;
  const entry = { ...state.media[key] };
  delete entry[field];
  if (field === "imageUrl") {
    delete entry.originalUrl;
    delete entry.crop;
  }
  return saveMediaEntry(key, entry);
}

const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

async function uploadFile(key, blob, suffix = "") {
  const ext = EXTENSIONS[blob.type];
  if (!ext) throw new ImageCropError("Use a JPG, PNG, WebP, GIF, or AVIF image.");
  const path = `${key.replace(/[^a-z0-9-]+/gi, "_")}/${Date.now()}${suffix}.${ext}`;
  try {
    await uploadToStorage(BUCKET, path, blob, { label: suffix ? "Saving original" : "Uploading image", denied: "Only the trainer account can upload Pilates images." });
  } catch (error) {
    throw new ImageCropError(error.message);
  }
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// Saves an image: either a cropped one from PhotoCropEditor ({ blob, original, crop }; `original`
// is null when only the crop of the saved original changed), or a data URL (the one-time move of
// images saved in the browser before, below). Uploads to Storage and saves the public URLs.
export async function uploadPilatesImage(key, input, { skipCheck = false } = {}) {
  if (!skipCheck && !canSave()) return false;
  if (typeof input === "string") {
    try {
      const imageUrl = await uploadFile(key, await (await fetch(input)).blob());
      return await saveMediaEntry(key, { ...state.media[key], imageUrl });
    } catch (error) {
      saveFailed("image", error);
      return false;
    }
  }
  // From the crop editor: errors go back to it, so it can show them and stay open.
  const { blob, original, crop } = input;
  const previous = state.media[key] || {};
  const imageUrl = await uploadFile(key, blob);
  let originalUrl = previous.originalUrl || null;
  if (original) {
    try {
      originalUrl = await uploadFile(key, original, "-original");
    } catch (error) {
      console.error("Couldn't keep the original image", error);
      originalUrl = null;
    }
  }
  const entry = { ...previous, imageUrl, crop };
  if (originalUrl) entry.originalUrl = originalUrl;
  else delete entry.originalUrl;
  if (!(await saveMediaEntry(key, entry))) throw new ImageCropError("Couldn't save the image. Please try again.");
  return true;
}

// ---- One-time move of content entered before this change ------------------------------------
// Pilates edits used to be saved in the trainer's browser (localStorage). These find them and
// upload them, skipping anything Supabase already has so newer content is never overwritten.
const LOCAL_CONTENT_KEY = "rival_exercise_content_v1"; // ExerciseContentContext
const LOCAL_MEDIA_KEY = "rival_program_media_v1"; // MediaContext

function readLocal(storageKey) {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || "{}") || {};
  } catch {
    return {};
  }
}

export function findLocalPilatesData() {
  const content = Object.entries(readLocal(LOCAL_CONTENT_KEY)).filter(([k]) => isPilatesContentKey(k));
  const media = Object.entries(readLocal(LOCAL_MEDIA_KEY)).filter(([k]) => isPilatesMediaKey(k));
  return { content, media };
}

function removeLocalKeys(storageKey, keys) {
  if (keys.length === 0) return;
  const data = readLocal(storageKey);
  for (const k of keys) delete data[k];
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
    // Let ExerciseContentContext / MediaContext pick up the change.
    window.dispatchEvent(new StorageEvent("storage", { key: storageKey }));
  } catch {
    // Leaving them in place is harmless: Pilates keys aren't read from localStorage anymore.
  }
}

// Returns { uploaded, skipped, failed }.
export async function uploadLocalPilatesData() {
  if (!canSave()) return { uploaded: 0, skipped: 0, failed: 0 };
  const { content, media } = findLocalPilatesData();
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  const doneContent = [];
  const doneMedia = [];

  for (const [key, entry] of content) {
    if (key in state.content) {
      skipped++;
      doneContent.push(key);
      continue;
    }
    const { error } = await supabase
      .from("pilates_class_content")
      .upsert({ ...parseClassKey(key), content: entry }, { onConflict: "class_type,class_number" });
    if (error) {
      console.error("Couldn't upload Pilates class", key, error);
      failed++;
    } else {
      update({ content: { ...state.content, [key]: entry } });
      uploaded++;
      doneContent.push(key);
    }
  }

  for (const [key, entry] of media) {
    const remote = state.media[key] || {};
    let ok = true;
    let did = false;
    if (entry.videoUrl && !remote.videoUrl) {
      did = true;
      ok = (await saveMediaEntry(key, { ...state.media[key], videoUrl: entry.videoUrl })) && ok;
    }
    if (entry.imageUrl && !remote.imageUrl) {
      did = true;
      ok = (await uploadPilatesImage(key, entry.imageUrl, { skipCheck: true })) && ok;
    }
    if (!ok) failed++;
    else {
      if (did) uploaded++;
      else skipped++;
      doneMedia.push(key);
    }
  }

  removeLocalKeys(LOCAL_CONTENT_KEY, doneContent);
  removeLocalKeys(LOCAL_MEDIA_KEY, doneMedia);
  return { uploaded, skipped, failed };
}
