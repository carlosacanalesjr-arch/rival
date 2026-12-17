"use client";

import { useSyncExternalStore } from "react";
import { supabase } from "@/app/lib/supabase";
import { ImageCropError, readCrop } from "@/app/lib/imageCrop";
import { FLAT_LEVEL_KEY, parentLevelKey } from "@/app/lib/programsData";

// Program images (hero banners, week cards, day thumbnails, exercise thumbnails), stored in
// Supabase so members see them on every device (supabase/migrations/20261230000000_program_images.sql).
// Image files go to the public "program-images" bucket; program_images holds where each goes.
//
// The app names each image spot with a media key (the same keys MediaContext used before):
//   program-hero:<program>                                     every level
//   week-bg:<program>:<level>:<week>
//   day-thumb:<program>:<level>:<week>:<day>
//   exercise:<program>:<level>:<week>:<day>:<section>:<index>
// <level> is a level key from programsData.js ("flat", "Intermediate", "Beginner~Police").
//
// Everything is loaded once for everyone (one small row per image) and kept in memory. Until the
// migration is run (status "missing"), MediaContext keeps using the trainer's browser as before.

const BUCKET = "program-images";
const MISSING_CODES = ["PGRST205", "PGRST202", "42P01", "42883"];
const isMissing = (error) => MISSING_CODES.includes(error?.code) || error?.status === 404;

// ---- Keys -----------------------------------------------------------------------------------
const PROGRAM_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SECTION = /^[a-z0-9-]{1,40}$/;
const int = (s, min, max) => (/^\d{1,3}$/.test(s) && Number(s) >= min && Number(s) <= max ? Number(s) : null);
const okLevel = (k) => typeof k === "string" && k.length >= 1 && k.length <= 40 && !/[:/]/.test(k);

// The database row's place columns for a media key, or null if it isn't a program image key.
export function parseImageKey(key) {
  if (typeof key !== "string") return null;
  const parts = key.split(":");
  const [prefix, programId] = parts;
  if (!PROGRAM_ID.test(programId || "") || programId === "pilates") return null;
  if (prefix === "program-hero" && parts.length === 2) return { kind: "hero", program_id: programId };
  const level = parts[2];
  if (!okLevel(level)) return null;
  const week = int(parts[3], 1, 104);
  if (week === null) return null;
  if (prefix === "week-bg" && parts.length === 4) return { kind: "week", program_id: programId, level_key: level, week };
  const day = int(parts[4], 1, 7);
  if (day === null) return null;
  if (prefix === "day-thumb" && parts.length === 5) return { kind: "day", program_id: programId, level_key: level, week, day };
  if (prefix === "exercise" && parts.length === 7 && SECTION.test(parts[5])) {
    const index = int(parts[6], 0, 199);
    if (index === null) return null;
    return { kind: "exercise", program_id: programId, level_key: level, week, day, section: parts[5], item_index: index };
  }
  return null;
}

export const isProgramImageKey = (key) => parseImageKey(key) !== null;

// The same spot at another level key.
function withLevel(key, level) {
  const parts = key.split(":");
  parts[2] = level;
  return parts.join(":");
}

// Keys to look in, most specific first: the level + focus, the level, then the shared images.
export function imageKeyChain(key) {
  const place = parseImageKey(key);
  if (!place) return [];
  if (place.kind === "hero") return [key];
  const chain = [];
  for (let level = place.level_key; level; level = parentLevelKey(level)) chain.push(withLevel(key, level));
  if (!chain.includes(withLevel(key, FLAT_LEVEL_KEY))) chain.push(withLevel(key, FLAT_LEVEL_KEY));
  return chain;
}

// ---- Store ----------------------------------------------------------------------------------
// status: "idle" | "loading" | "ready" | "missing" (migration not run) | "error"
const SERVER_STATE = { status: "idle", images: {} };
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

export function useProgramImagesState() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

function rowToEntry(row) {
  const entry = { imageUrl: row.image_url };
  if (row.image_original_url) entry.originalUrl = row.image_original_url;
  const crop = readCrop(row.image_crop);
  if (crop) entry.crop = crop;
  return entry;
}

let loading = null;
export function loadProgramImages({ force = false } = {}) {
  if (loading && !force) return loading;
  if (!force && (state.status === "ready" || state.status === "missing")) return Promise.resolve();
  update({ status: state.status === "ready" ? "ready" : "loading" });
  loading = (async () => {
    try {
      const { data, error } = await supabase
        .from("program_images")
        .select("media_key, image_url, image_original_url, image_crop");
      if (error) {
        if (isMissing(error)) update({ status: "missing" });
        else {
          console.error("Couldn't load program images", error);
          update({ status: "error" });
        }
        return;
      }
      const images = {};
      for (const row of data || []) images[row.media_key] = rowToEntry(row);
      update({ status: "ready", images });
    } catch (error) {
      console.error("Couldn't load program images", error);
      update({ status: "error" });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

// The image for a spot, looking through the level chain. Returns { key, entry } (key is where it
// was found) or null.
export function findImage(images, key) {
  for (const k of imageKeyChain(key)) if (images[k]?.imageUrl) return { key: k, entry: images[k] };
  return null;
}

// ---- Saving (trainer only; the database and bucket reject anyone else) ----------------------
function storagePath(url) {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = typeof url === "string" ? url.indexOf(marker) : -1;
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}

// Best effort: a leftover file only costs storage.
function removeFiles(urls) {
  const paths = urls.map(storagePath).filter(Boolean);
  if (paths.length) supabase.storage.from(BUCKET).remove(paths).catch(() => {});
}

const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
let uploadCount = 0;

async function uploadFile(key, blob, suffix = "") {
  const ext = EXTENSIONS[blob.type];
  if (!ext) throw new ImageCropError("Use a JPG, PNG, WebP, GIF, or AVIF image.");
  const place = parseImageKey(key);
  const folder = [place.program_id, place.level_key || "all", place.kind]
    .map((s) => String(s).replace(/[^A-Za-z0-9-]+/g, "_"))
    .join("/");
  const name = `${key.split(":").slice(3).join("-") || "image"}-${Date.now()}-${++uploadCount}${suffix}.${ext}`;
  const path = `${folder}/${name.replace(/[^A-Za-z0-9.-]+/g, "_")}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message || "")) throw new ImageCropError("Program images aren't set up yet. Run the program_images migration in Supabase.");
    if (/row-level security|unauthorized|403/i.test(error.message || "")) throw new ImageCropError("Only the trainer account can upload program images.");
    throw new ImageCropError("Couldn't upload the image. Please try again.");
  }
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function writeRow(key, entry) {
  const row = {
    ...parseImageKey(key),
    media_key: key,
    image_url: entry.imageUrl,
    image_original_url: entry.originalUrl || null,
    image_crop: entry.crop || null,
  };
  const { error } = await supabase.from("program_images").upsert(row, { onConflict: "media_key" });
  return error;
}

// Saves a cropped image from PhotoCropEditor ({ blob, original, crop }; `original` is null when
// only the crop of the saved original changed) at exactly `key`. Errors are thrown as
// ImageCropError so the editor can show them and stay open.
// `keepOriginalUrl` is the original to keep when only the crop changed and `key` has no image of
// its own yet (re-cropping an image shown from another level saves a copy at this level).
export async function saveProgramImage(key, { blob, original, crop }, { keepOriginalUrl = null } = {}) {
  if (!parseImageKey(key)) throw new ImageCropError("This image spot can't be saved.");
  const previous = state.images[key] || {};
  const imageUrl = await uploadFile(key, blob);
  let originalUrl = original ? null : previous.originalUrl || keepOriginalUrl || null;
  if (original) {
    try {
      originalUrl = await uploadFile(key, original, "-original");
    } catch (error) {
      console.error("Couldn't keep the original image", error);
    }
  }
  const entry = { imageUrl, crop };
  if (originalUrl) entry.originalUrl = originalUrl;
  const error = await writeRow(key, entry);
  if (error) {
    removeFiles([imageUrl, original ? originalUrl : null]);
    console.error("Couldn't save program image", error);
    throw new ImageCropError(isMissing(error) ? "Program images aren't set up yet. Run the program_images migration in Supabase." : "Couldn't save the image. Please try again.");
  }
  update({ images: { ...state.images, [key]: entry } });
  const stale = [previous.imageUrl];
  if (previous.originalUrl && previous.originalUrl !== entry.originalUrl) stale.push(previous.originalUrl);
  removeFiles(stale);
}

// Removes the image saved at exactly `key`.
export async function removeProgramImage(key) {
  const previous = state.images[key];
  if (!previous) return true;
  const next = { ...state.images };
  delete next[key];
  update({ images: next });
  const { error } = await supabase.from("program_images").delete().eq("media_key", key);
  if (error) {
    console.error("Couldn't remove program image", error);
    window.alert("Couldn't remove the image. Please try again.");
    update({ images: { ...state.images, [key]: previous } });
    return false;
  }
  removeFiles([previous.imageUrl, previous.originalUrl]);
  return true;
}

// Exercise thumbnails are saved by position. When the exercise at `index` is removed from a
// section, its image goes and the ones below move up one, so each stays with its exercise.
// `prefix` is "exercise:<program>:<level>:<week>:<day>:<section>".
export async function shiftExerciseImagesUp(prefix, index, count) {
  if (state.status !== "ready") return;
  const at = (i) => `${prefix}:${i}`;
  if (state.images[at(index)]) await removeProgramImage(at(index));
  for (let i = index + 1; i < count; i++) {
    const entry = state.images[at(i)];
    if (!entry) continue;
    const place = parseImageKey(at(i - 1));
    const { error } = await supabase
      .from("program_images")
      .update({ item_index: place.item_index })
      .eq("media_key", at(i));
    if (error) {
      console.error("Couldn't move exercise image", error);
      continue;
    }
    const next = { ...state.images, [at(i - 1)]: entry };
    delete next[at(i)];
    update({ images: next });
  }
}

// ---- One-time move of images saved in this browser before this change ----------------------
const LOCAL_MEDIA_KEY = "rival_program_media_v1"; // MediaContext

function readLocal() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_MEDIA_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

// [key, entry] pairs of program images still saved in this browser.
export function findLocalProgramImages() {
  return Object.entries(readLocal()).filter(([k, e]) => isProgramImageKey(k) && typeof e?.imageUrl === "string" && e.imageUrl);
}

function dropLocalImages(keys) {
  if (keys.length === 0) return;
  const data = readLocal();
  for (const k of keys) {
    const entry = { ...data[k] };
    delete entry.imageUrl;
    delete entry.originalUrl;
    delete entry.crop;
    if (Object.keys(entry).length === 0) delete data[k];
    else data[k] = entry; // keeps a video link saved with it
  }
  try {
    localStorage.setItem(LOCAL_MEDIA_KEY, JSON.stringify(data));
    window.dispatchEvent(new StorageEvent("storage", { key: LOCAL_MEDIA_KEY }));
  } catch {
    // Leaving them is harmless: program images aren't read from this browser once uploaded.
  }
}

const toBlob = async (url) => (await fetch(url)).blob();

// Uploads every program image saved in this browser. A spot that already has an image in
// Supabase is skipped, so nothing newer is overwritten. Returns { uploaded, skipped, failed }.
export async function uploadLocalProgramImages(onProgress) {
  await loadProgramImages();
  if (state.status !== "ready") return { uploaded: 0, skipped: 0, failed: 0, notReady: true };
  const local = findLocalProgramImages();
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  const done = [];
  for (const [key, entry] of local) {
    onProgress?.(uploaded + skipped + failed, local.length);
    if (state.images[key]?.imageUrl) {
      skipped++;
      done.push(key);
      continue;
    }
    try {
      const blob = await toBlob(entry.imageUrl);
      const original = entry.originalUrl ? await toBlob(entry.originalUrl) : null;
      await saveProgramImage(key, { blob, original, crop: readCrop(entry.crop) || null });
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
