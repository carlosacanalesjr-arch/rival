"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import {
  isPilatesMediaKey,
  usePilatesStoreState,
  uploadPilatesImage,
  setPilatesMediaField,
  clearPilatesMediaField,
} from "@/app/lib/pilates/pilatesStore";
import { blobToDataUrl, ImageCropError } from "@/app/lib/imageCrop";

// Placeholder media store for program/day/exercise images and video links until a real
// backend exists. Everything else in this app is either hardcoded seed data or
// localStorage (see AuthContext), so this follows the same external-store pattern: a flat
// map of `key -> { imageUrl?, videoUrl? }` persisted to localStorage as data URLs, keyed by
// strings the callers build themselves (e.g. `program-hero:${program.id}`).
const MediaContext = createContext(null);
const STORAGE_KEY = "rival_program_media_v1";

const EMPTY_MEDIA = {};
let cachedRaw;
let cachedMedia = EMPTY_MEDIA;
const listeners = new Set();

function readRaw() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function getSnapshot() {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedMedia = raw ? JSON.parse(raw) : {};
    } catch {
      cachedMedia = {};
    }
  }
  return cachedMedia;
}

function getServerSnapshot() {
  return EMPTY_MEDIA;
}

function subscribe(callback) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function writeMedia(nextMedia) {
  let saved = true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextMedia));
  } catch {
    // Storage full or unavailable (e.g. private browsing) — uploads just won't survive a reload.
    saved = false;
  }
  cachedRaw = undefined;
  listeners.forEach((listener) => listener());
  return saved;
}

export function MediaProvider({ children }) {
  const media = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setEntryField = (key, field, value) => {
    writeMedia({ ...media, [key]: { ...media[key], [field]: value } });
  };

  const clearEntryField = (key, field) => {
    const existing = media[key];
    if (!existing || !(field in existing)) return;
    const nextEntry = { ...existing };
    delete nextEntry[field];
    const next = { ...media };
    if (Object.keys(nextEntry).length === 0) delete next[key];
    else next[key] = nextEntry;
    writeMedia(next);
  };

  // A cropped image from PhotoCropEditor: the crop (shown), a smaller copy of the original (to
  // re-crop later; kept from before when only the crop changed) and the crop position.
  const saveCroppedImage = async (key, { blob, original, crop }) => {
    const imageUrl = await blobToDataUrl(blob);
    const existing = media[key] || {};
    const originalUrl = original ? await blobToDataUrl(original) : existing.originalUrl || null;
    const entry = { ...existing, imageUrl, crop };
    if (originalUrl) entry.originalUrl = originalUrl;
    else delete entry.originalUrl;
    if (!writeMedia({ ...getSnapshot(), [key]: entry })) {
      throw new ImageCropError("This device's storage is full, so the image couldn't be saved. Remove a few images and try again.");
    }
  };

  const removeImage = (key) => {
    const existing = media[key];
    if (!existing) return;
    const nextEntry = { ...existing };
    delete nextEntry.imageUrl;
    delete nextEntry.originalUrl;
    delete nextEntry.crop;
    const next = { ...media };
    if (Object.keys(nextEntry).length === 0) delete next[key];
    else next[key] = nextEntry;
    writeMedia(next);
  };

  const value = {
    saveCroppedImage,
    removeImage,
    setVideoUrl: (key, url) => setEntryField(key, "videoUrl", url),
    removeVideoUrl: (key) => clearEntryField(key, "videoUrl"),
    getEntry: (key) => media[key],
  };

  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>;
}

// `fallback` ({ imageUrl, videoUrl }) is shown when nothing is saved under the key: the links an
// exercise carries from a CSV upload (app/lib/programUpload.js). imageFromUpload /
// videoFromUpload say a link came from there (so it's changed in the file, not removed here).
export function useMedia(key, fallback) {
  const ctx = useContext(MediaContext);
  const pilates = usePilatesStoreState();
  if (!ctx) {
    throw new Error("useMedia must be used within a MediaProvider");
  }
  // Pilates media is stored in Supabase so members see it (app/lib/pilates/pilatesStore.js).
  if (isPilatesMediaKey(key)) {
    const entry = pilates.media[key];
    return {
      imageUrl: entry?.imageUrl || null,
      videoUrl: entry?.videoUrl || null,
      originalUrl: entry?.originalUrl || null,
      crop: entry?.crop || null,
      saveCroppedImage: (result) => uploadPilatesImage(key, result),
      removeImage: () => clearPilatesMediaField(key, "imageUrl"),
      setVideoUrl: (url) => setPilatesMediaField(key, "videoUrl", url),
      removeVideoUrl: () => clearPilatesMediaField(key, "videoUrl"),
    };
  }
  const entry = ctx.getEntry(key);
  return {
    imageUrl: entry?.imageUrl || fallback?.imageUrl || null,
    videoUrl: entry?.videoUrl || fallback?.videoUrl || null,
    imageFromUpload: !entry?.imageUrl && Boolean(fallback?.imageUrl),
    videoFromUpload: !entry?.videoUrl && Boolean(fallback?.videoUrl),
    originalUrl: entry?.imageUrl ? entry.originalUrl || null : null,
    crop: entry?.imageUrl ? entry.crop || null : null,
    saveCroppedImage: (result) => ctx.saveCroppedImage(key, result),
    removeImage: () => ctx.removeImage(key),
    setVideoUrl: (url) => ctx.setVideoUrl(key, url),
    removeVideoUrl: () => ctx.removeVideoUrl(key),
  };
}
