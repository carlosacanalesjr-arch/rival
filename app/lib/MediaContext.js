"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import {
  isPilatesMediaKey,
  usePilatesStoreState,
  uploadPilatesImage,
  setPilatesMediaField,
  clearPilatesMediaField,
} from "@/app/lib/pilates/pilatesStore";
import { blobToDataUrl, ImageCropError } from "@/app/lib/imageCrop";
import {
  findImage,
  imageKeyChain,
  isProgramImageKey,
  loadProgramImages,
  parseImageKey,
  removeProgramImage,
  saveProgramImage,
  useProgramImagesState,
} from "@/app/lib/programImages";
import { isSiteImageKey, removeSiteImage, saveSiteImage, useSiteImagesState, watchSiteImages } from "@/app/lib/siteImages";

// Program images (hero banners, week cards, day and exercise thumbnails) are stored in Supabase
// (app/lib/programImages.js), and so are Pilates media (app/lib/pilates/pilatesStore.js) and badge
// and category images (app/lib/siteImages.js). Exercise video links added inline are still this
// placeholder store, and the images fall back to it until their migration is run.
//
// Placeholder media store for images and video links. Everything else in this app is either hardcoded seed data or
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

  // Program images are public, so they load for everyone, signed in or not.
  useEffect(() => {
    loadProgramImages();
  }, []);
  // Badge and category images: signed-in accounts only, so (re)loaded on sign-in.
  useEffect(() => watchSiteImages(), []);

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
//
// Program image keys look through the level chain (level + focus, level, shared): see
// programImages.js. `options.exactLevel` (the admin editor) saves at exactly `key`, even when the
// image shown comes from a less specific level (then `inheritedFrom` names that level). Otherwise a
// change replaces the image that's shown, wherever it's saved.
export function useMedia(key, fallback, options = {}) {
  const ctx = useContext(MediaContext);
  const pilates = usePilatesStoreState();
  const programImages = useProgramImagesState();
  const siteImages = useSiteImagesState();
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
  // Badge and category images: Supabase once their migration is run (until then this browser).
  // An image still saved only in this browser shows until it's uploaded (Admin home).
  if (isSiteImageKey(key) && siteImages.status !== "missing") {
    const saved = siteImages.images[key];
    const shown = saved || (entry?.imageUrl ? entry : null);
    return {
      imageUrl: shown?.imageUrl || fallback?.imageUrl || null,
      videoUrl: entry?.videoUrl || fallback?.videoUrl || null,
      imageFromUpload: !shown && Boolean(fallback?.imageUrl),
      videoFromUpload: !entry?.videoUrl && Boolean(fallback?.videoUrl),
      originalUrl: shown?.originalUrl || null,
      crop: shown?.crop || null,
      saveCroppedImage: (result) => saveSiteImage(key, result),
      removeImage: () => (saved ? removeSiteImage(key) : ctx.removeImage(key)),
      setVideoUrl: (url) => ctx.setVideoUrl(key, url),
      removeVideoUrl: () => ctx.removeVideoUrl(key),
    };
  }
  if (isProgramImageKey(key)) {
    if (programImages.status !== "missing") return programImageMedia(ctx, key, entry, fallback, programImages.images, options);
    // Before the migration: this browser's images, through the same level chain.
    const localKey = options.exactLevel ? key : imageKeyChain(key).find((k) => ctx.getEntry(k)?.imageUrl) || key;
    const image = ctx.getEntry(localKey);
    return {
      imageUrl: image?.imageUrl || fallback?.imageUrl || null,
      videoUrl: entry?.videoUrl || fallback?.videoUrl || null,
      imageFromUpload: !image?.imageUrl && Boolean(fallback?.imageUrl),
      videoFromUpload: !entry?.videoUrl && Boolean(fallback?.videoUrl),
      originalUrl: image?.imageUrl ? image.originalUrl || null : null,
      crop: image?.imageUrl ? image.crop || null : null,
      saveCroppedImage: (result) => ctx.saveCroppedImage(localKey, result),
      removeImage: () => ctx.removeImage(localKey),
      setVideoUrl: (url) => ctx.setVideoUrl(key, url),
      removeVideoUrl: () => ctx.removeVideoUrl(key),
    };
  }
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

function programImageMedia(ctx, key, localEntry, fallback, images, { exactLevel = false } = {}) {
  const found = findImage(images, key);
  const shown = found?.entry;
  const inherited = Boolean(found && found.key !== key);
  const target = exactLevel || !found ? key : found.key;
  return {
    imageUrl: shown?.imageUrl || fallback?.imageUrl || null,
    videoUrl: localEntry?.videoUrl || fallback?.videoUrl || null,
    imageFromUpload: !shown && Boolean(fallback?.imageUrl),
    videoFromUpload: !localEntry?.videoUrl && Boolean(fallback?.videoUrl),
    originalUrl: shown?.originalUrl || null,
    crop: shown ? shown.crop || null : null,
    inheritedFrom: exactLevel && inherited ? parseImageKey(found.key).level_key : null,
    saveCroppedImage: (result) => saveProgramImage(target, result, { keepOriginalUrl: shown?.originalUrl || null }),
    // In the admin editor only this level's own image can be removed.
    removeImage: () => (exactLevel && inherited ? undefined : removeProgramImage(target)),
    canRemoveImage: Boolean(shown) && !(exactLevel && inherited),
    setVideoUrl: (url) => ctx.setVideoUrl(key, url),
    removeVideoUrl: () => ctx.removeVideoUrl(key),
  };
}
