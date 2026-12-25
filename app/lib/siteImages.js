"use client";

import { useSyncExternalStore } from "react";
import { uploadToStorage } from "@/app/lib/imageUpload";
import { supabase } from "@/app/lib/supabase";
import { ImageCropError, readCrop } from "@/app/lib/imageCrop";

// The trainer's other images: badge artwork (`badge-<id>`) and program category backgrounds
// (`category-bg:<slug>`). These used to be saved only in the trainer's browser (localStorage), so
// nobody else saw them and they were lost with the browser's data. Now: the public.site_images
// table (supabase/migrations/20270114000000_image_uploads.sql) + files in the program-images
// bucket under site/. Signed-in accounts can see them; only the trainer can change them. Until that
// migration is run (status "missing"), MediaContext keeps using this browser as before.

const BUCKET = "program-images";
const MISSING_CODES = ["PGRST205", "PGRST202", "42P01", "42883"];
const isMissing = (error) => MISSING_CODES.includes(error?.code) || error?.status === 404;

const SITE_KEY = /^(badge-[A-Za-z0-9_-]{1,80}|category-bg:[a-z0-9-]{1,60})$/;
export const isSiteImageKey = (key) => typeof key === "string" && SITE_KEY.test(key);

// status: "idle" | "loading" | "ready" | "missing" (migration not run) | "error"
const SERVER_STATE = { status: "idle", images: {} };
let state = SERVER_STATE;
const listeners = new Set();
function update(patch) {
  state = { ...state, ...patch };
  listeners.forEach((cb) => cb());
}
const subscribe = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
export const siteImagesReady = () => state.status === "ready";
export const useSiteImagesState = () => useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);

function rowToEntry(row) {
  const entry = { imageUrl: row.image_url };
  if (row.image_original_url) entry.originalUrl = row.image_original_url;
  const crop = readCrop(row.image_crop);
  if (crop) entry.crop = crop;
  return entry;
}

let loading = null;
export function loadSiteImages({ force = false } = {}) {
  if (loading && !force) return loading;
  if (!force && (state.status === "ready" || state.status === "missing")) return Promise.resolve();
  update({ status: state.status === "ready" ? "ready" : "loading" });
  loading = (async () => {
    try {
      // Signed-in accounts only (no anon access): wait for a session (see watchSiteImages).
      const { data: auth } = await supabase.auth.getSession();
      if (!auth?.session) {
        update({ status: "idle" });
        return;
      }
      const { data, error } = await supabase.from("site_images").select("media_key, image_url, image_original_url, image_crop").limit(2000);
      if (error) {
        if (isMissing(error)) update({ status: "missing" });
        else {
          console.error("Couldn't load site images", error);
          update({ status: "error" });
        }
        return;
      }
      const images = {};
      for (const row of data || []) images[row.media_key] = rowToEntry(row);
      update({ status: "ready", images });
    } catch (error) {
      console.error("Couldn't load site images", error);
      update({ status: "error" });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

// Loads now, and again whenever someone signs in. Returns the unsubscribe.
export function watchSiteImages() {
  loadSiteImages();
  const { data } = supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN") loadSiteImages({ force: true });
  });
  return () => data?.subscription?.unsubscribe();
}

function storagePath(url) {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = typeof url === "string" ? url.indexOf(marker) : -1;
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}
function removeFiles(urls) {
  const paths = urls.map(storagePath).filter((p) => p?.startsWith("site/"));
  if (paths.length) supabase.storage.from(BUCKET).remove(paths).catch(() => {});
}

const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
let uploads = 0;
async function uploadFile(key, blob, suffix = "") {
  const ext = EXTENSIONS[blob.type] || "jpg";
  const path = `site/${key.replace(/[^A-Za-z0-9-]+/g, "_")}/${Date.now()}-${++uploads}${suffix}.${ext}`;
  try {
    await uploadToStorage(BUCKET, path, blob, { label: suffix ? "Saving original" : "Uploading image", denied: "Only the trainer account can change these images." });
  } catch (error) {
    throw new ImageCropError(error.message);
  }
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// Saves a cropped image from PhotoCropEditor ({ blob, original, crop }; `original` is null when
// only the crop changed). Throws ImageCropError (shown by the editor, which stays open).
export async function saveSiteImage(key, { blob, original, crop }) {
  if (!isSiteImageKey(key)) throw new ImageCropError("This image spot can't be saved.");
  const previous = state.images[key] || {};
  const imageUrl = await uploadFile(key, blob);
  let originalUrl = original ? null : previous.originalUrl || null;
  if (original) originalUrl = await uploadFile(key, original, "-original").catch(() => null);
  const row = { media_key: key, image_url: imageUrl, image_original_url: originalUrl, image_crop: crop || null, updated_at: new Date().toISOString() };
  const { data, error } = await supabase.from("site_images").upsert(row, { onConflict: "media_key" }).select("media_key");
  if (error || !data?.length) {
    removeFiles([imageUrl, original ? originalUrl : null]);
    console.error("Couldn't save site image", error);
    throw new ImageCropError(isMissing(error) ? "Image saving isn't set up yet. Run the image uploads migration in Supabase." : "Uploaded, but couldn't save the image. Try again.");
  }
  const entry = { imageUrl, crop };
  if (originalUrl) entry.originalUrl = originalUrl;
  update({ images: { ...state.images, [key]: entry } });
  const stale = [previous.imageUrl];
  if (previous.originalUrl && previous.originalUrl !== originalUrl) stale.push(previous.originalUrl);
  removeFiles(stale);
}

export async function removeSiteImage(key) {
  const previous = state.images[key];
  if (!previous) return true;
  const next = { ...state.images };
  delete next[key];
  update({ images: next });
  const { error } = await supabase.from("site_images").delete().eq("media_key", key);
  if (error) {
    console.error("Couldn't remove site image", error);
    window.alert("Couldn't remove the image. Please try again.");
    update({ images: { ...state.images, [key]: previous } });
    return false;
  }
  removeFiles([previous.imageUrl, previous.originalUrl]);
  return true;
}

// ---- One-time move of the images saved in this browser before ------------------------------
const LOCAL_MEDIA_KEY = "rival_program_media_v1"; // MediaContext
function readLocal() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_MEDIA_KEY) || "{}") || {};
  } catch {
    return {};
  }
}
export function findLocalSiteImages() {
  return Object.entries(readLocal()).filter(([k, e]) => isSiteImageKey(k) && typeof e?.imageUrl === "string" && e.imageUrl);
}
function dropLocalImages(keys) {
  if (!keys.length) return;
  const data = readLocal();
  for (const k of keys) {
    const entry = { ...data[k] };
    delete entry.imageUrl;
    delete entry.originalUrl;
    delete entry.crop;
    if (Object.keys(entry).length === 0) delete data[k];
    else data[k] = entry;
  }
  try {
    localStorage.setItem(LOCAL_MEDIA_KEY, JSON.stringify(data));
    window.dispatchEvent(new StorageEvent("storage", { key: LOCAL_MEDIA_KEY }));
  } catch {
    // Harmless: saved images are read from Supabase once uploaded.
  }
}
const toBlob = async (url) => (await fetch(url)).blob();

// Uploads the badge/category images saved in this browser; a spot that already has one in
// Supabase keeps it. Returns { uploaded, skipped, failed }.
export async function uploadLocalSiteImages(onProgress, offset = 0, total) {
  await loadSiteImages();
  const local = findLocalSiteImages();
  if (state.status !== "ready") return { uploaded: 0, skipped: 0, failed: local.length };
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  const done = [];
  for (const [key, entry] of local) {
    onProgress?.(offset + uploaded + skipped + failed, total ?? local.length);
    if (state.images[key]?.imageUrl) {
      skipped++;
      done.push(key);
      continue;
    }
    try {
      const blob = await toBlob(entry.imageUrl);
      const original = entry.originalUrl ? await toBlob(entry.originalUrl) : null;
      await saveSiteImage(key, { blob, original, crop: readCrop(entry.crop) || null });
      uploaded++;
      done.push(key);
    } catch (error) {
      console.error("Couldn't upload saved image", key, error);
      failed++;
    }
  }
  dropLocalImages(done);
  return { uploaded, skipped, failed };
}
