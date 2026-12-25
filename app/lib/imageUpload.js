"use client";

import { supabase } from "@/app/lib/supabase";

// Every image upload in the app goes through here:
//
//   prepareImage(file)    any photo a phone or computer gives us (JPG, PNG, WebP, HEIC/HEIF from
//                         an iPhone) -> a JPEG (or the original, when it's already small enough),
//                         at most ~2000px on the long edge and under 2 MB. HEIC is decoded by the
//                         browser where it can (Safari), otherwise by libheif in a worker
//                         (heic-to, loaded only when needed).
//   uploadToStorage(...)  sends a file to a Supabase Storage bucket with upload progress, and turns
//                         every failure into a message a member can act on.
//   upload activity       a tiny store the <UploadStatus /> pill reads, so every upload shows
//                         its progress (and failure) without each screen wiring its own.
//
// Errors are ImageUploadError, whose message is meant to be shown as is.

export class ImageUploadError extends Error {
  constructor(message, { code = "failed", cause } = {}) {
    super(message);
    this.name = "ImageUploadError";
    this.code = code;
    if (cause) this.cause = cause;
  }
}

export const MAX_SOURCE_BYTES = 50 * 1024 * 1024; // what a phone can hand us; we shrink it
export const TARGET_EDGE = 2000;
export const TARGET_BYTES = 2 * 1024 * 1024;
// For <input type="file" accept=…>. "image/*" lets iOS hand over its photos (converting HEIC when
// it wants to); the extensions let desktop pickers show .heic files.
export const IMAGE_ACCEPT = "image/*,.heic,.heif";
export const IMAGE_FORMATS_TEXT = "JPG, PNG, WebP or HEIC";

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "image/gif", "image/avif"];
const EXT = /\.(jpe?g|png|webp|heic|heif|gif|avif)$/i;
const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"];

const mb = (bytes) => `${Math.round(bytes / (1024 * 1024))} MB`;

// Whether a picked file looks like a photo we can take (some browsers give HEIC files no type).
export function isImageFile(file) {
  if (!file) return false;
  if (TYPES.includes(file.type)) return true;
  if (file.type && !file.type.startsWith("image/") && file.type !== "application/octet-stream") return false;
  return EXT.test(file.name || "") || file.type.startsWith("image/");
}

// The checks to run as soon as a file is picked. Throws ImageUploadError.
export function checkImageFile(file) {
  if (!isImageFile(file)) throw new ImageUploadError(`That file isn't a photo. Use a ${IMAGE_FORMATS_TEXT} image.`, { code: "type" });
  if (file.size > MAX_SOURCE_BYTES) throw new ImageUploadError(`Photo too large (over ${mb(MAX_SOURCE_BYTES)}). Choose a smaller photo.`, { code: "too_large" });
}

// HEIC/HEIF by its first bytes ("ftyp" + brand), whatever the file is called.
export async function isHeicFile(blob) {
  if (/image\/hei[cf]/.test(blob.type || "") || /\.hei[cf]$/i.test(blob.name || "")) return true;
  try {
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const text = String.fromCharCode(...head);
    return text.slice(4, 8) === "ftyp" && HEIC_BRANDS.includes(text.slice(8, 12));
  } catch {
    return false;
  }
}

function decodeWithBrowser(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url);
        return reject(new Error("empty image"));
      }
      resolve({ img, url, natural: { w: img.naturalWidth, h: img.naturalHeight } });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode failed"));
    };
    img.src = url;
  });
}

// HEIC -> JPEG with libheif (for browsers that can't show HEIC: Chrome, Firefox, Android).
export async function heicToJpeg(blob) {
  try {
    const { heicTo } = await import("heic-to/next");
    return await heicTo({ blob, type: "image/jpeg", quality: 0.92 });
  } catch (err) {
    throw new ImageUploadError("Couldn't open that iPhone photo (HEIC). Try again, or export it as a JPG.", { code: "heic", cause: err });
  }
}

// A blob the browser can draw: the file itself, or a JPEG made from a HEIC it can't show.
// Returns { blob, img, url, natural }; revoke `url` when done.
export async function decodeImage(file) {
  try {
    return { blob: file, ...(await decodeWithBrowser(file)) };
  } catch {
    if (!(await isHeicFile(file))) {
      throw new ImageUploadError(`Couldn't open that photo. Try a ${IMAGE_FORMATS_TEXT} image.`, { code: "decode" });
    }
  }
  const jpeg = await withPreparing("Converting photo", () => heicToJpeg(file));
  try {
    return { blob: jpeg, ...(await decodeWithBrowser(jpeg)) };
  } catch {
    throw new ImageUploadError("Couldn't open that iPhone photo (HEIC). Export it as a JPG and try again.", { code: "heic" });
  }
}

function encode(img, natural, edge, quality) {
  const scale = Math.min(1, edge / Math.max(natural.w, natural.h));
  const w = Math.max(1, Math.round(natural.w * scale));
  const h = Math.max(1, Math.round(natural.h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageUploadError("Couldn't process that photo on this device. Try another one.", { code: "canvas" });
  ctx.fillStyle = "#fff"; // JPEG has no transparency: keep transparent parts white
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new ImageUploadError("Couldn't process that photo on this device. Try another one.", { code: "canvas" }))),
      "image/jpeg",
      quality
    )
  );
}

// Any picked photo -> an upload-ready image: at most `maxEdge` px on its long edge and under
// `maxBytes`. Small JPG/PNG/WebP files are passed through untouched (no extra quality loss);
// everything else becomes a JPEG. `keepGif` passes small GIFs through (animated story GIFs).
// Throws ImageUploadError.
export async function prepareImage(file, { maxEdge = TARGET_EDGE, maxBytes = TARGET_BYTES, keepGif = false } = {}) {
  checkImageFile(file);
  if (keepGif && file.type === "image/gif" && file.size <= maxBytes) return file;
  const decoded = await decodeImage(file);
  try {
    const { natural, img } = decoded;
    const fits = Math.max(natural.w, natural.h) <= maxEdge && file.size <= maxBytes;
    if (fits && decoded.blob === file && ["image/jpeg", "image/png", "image/webp"].includes(file.type)) return file;
    let edge = Math.min(maxEdge, Math.max(natural.w, natural.h));
    for (const quality of [0.86, 0.78, 0.7, 0.62]) {
      const out = await encode(img, natural, edge, quality);
      if (out.size <= maxBytes) return out;
      if (quality <= 0.7) edge = Math.round(edge * 0.8);
    }
    for (let i = 0; i < 3; i++) {
      edge = Math.round(edge * 0.75);
      const out = await encode(img, natural, edge, 0.62);
      if (out.size <= maxBytes) return out;
    }
    throw new ImageUploadError("Photo too large to upload, even after shrinking it. Try a different photo.", { code: "too_large" });
  } finally {
    URL.revokeObjectURL(decoded.url);
  }
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new ImageUploadError("Couldn't read that photo. Try another one.", { code: "read" }));
    reader.readAsDataURL(blob);
  });
}

// ---- Upload activity (read by app/components/UploadStatus.js) -------------------------------
let activity = []; // [{ id, label, phase: "preparing" | "uploading" | "error", progress, message }]
const listeners = new Set();
let nextId = 0;
const emit = () => listeners.forEach((l) => l());
export const uploadActivity = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: () => activity,
  getServer: () => EMPTY,
  dismiss(id) {
    activity = activity.filter((a) => a.id !== id);
    emit();
  },
};
const EMPTY = [];
function setActivity(id, patch) {
  const exists = activity.some((a) => a.id === id);
  activity = exists ? activity.map((a) => (a.id === id ? { ...a, ...patch } : a)) : [...activity, { id, ...patch }];
  emit();
}
function endActivity(id, error) {
  if (!error) {
    activity = activity.filter((a) => a.id !== id);
    emit();
    return;
  }
  setActivity(id, { phase: "error", message: error.message || "Upload failed. Try again." });
  setTimeout(() => uploadActivity.dismiss(id), 8000);
}

// Shows a failure in the upload pill (for spots too small to show their own message).
export function reportUploadError(message) {
  endActivity(++nextId, { message });
}

// Shows "Preparing photo…" while `fn` runs (shrinking / converting); errors show too.
export async function withPreparing(label, fn) {
  const id = ++nextId;
  setActivity(id, { label, phase: "preparing", progress: null });
  try {
    const out = await fn();
    endActivity(id);
    return out;
  } catch (err) {
    endActivity(id, err);
    throw err;
  }
}

// ---- Storage --------------------------------------------------------------------------------
const STORAGE_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL || ""}/storage/v1/object`;
const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

// The friendly message for a failed upload.
export function uploadErrorMessage(status, text, { what = "photo", denied } = {}) {
  const t = String(text || "");
  if (status === 413 || /too large|maximum allowed size|exceeded/i.test(t)) return `Photo too large. Try a smaller ${what}.`;
  if (status === 415 || /mime type|invalid_mime|not supported/i.test(t)) return `That file type isn't supported. Use a ${IMAGE_FORMATS_TEXT} image.`;
  if (/bucket not found/i.test(t)) return "Image uploads aren't set up yet (storage bucket missing). Run the storage migration in Supabase.";
  if (status === 401 || /jwt|expired|invalid.*token/i.test(t)) return "Your session expired. Sign in again, then retry.";
  if (status === 403 || /row-level security|unauthorized|not allowed/i.test(t)) return denied || "You don't have permission to upload here.";
  if (status === 409 || /already exists|duplicate/i.test(t)) return "Upload failed (that file already exists). Try again.";
  if (status === 0) return "Upload failed. Check your connection and try again.";
  return "Upload failed, try again.";
}

function sendOnce(url, blob, headers, onProgress) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => resolve({ status: 0, text: "" });
    xhr.ontimeout = () => resolve({ status: 0, text: "" });
    xhr.timeout = 120_000;
    xhr.send(blob);
  });
}

// Uploads `blob` to `bucket`/`path` as the signed-in member (Storage policies apply), with progress
// in the upload pill. Retries once on a dropped connection or a server error. Returns the path.
//   label     what the pill says ("Uploading profile photo…")
//   denied    the message when the bucket's policy refuses this account
export async function uploadToStorage(bucket, path, blob, { label = "Uploading photo", denied, what, upsert = false } = {}) {
  const id = ++nextId;
  setActivity(id, { label, phase: "uploading", progress: 0 });
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) throw new ImageUploadError("You're signed out. Sign in again, then retry.", { code: "auth" });
    const headers = {
      authorization: `Bearer ${token}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
      "content-type": blob.type || "application/octet-stream",
      "cache-control": "max-age=3600",
      "x-upsert": upsert ? "true" : "false",
    };
    const url = `${STORAGE_URL}/${encodeURIComponent(bucket)}/${encodePath(path)}`;
    const onProgress = (p) => setActivity(id, { progress: p });
    let res = await sendOnce(url, blob, headers, onProgress);
    if (res.status === 0 || res.status >= 500) res = await sendOnce(url, blob, headers, onProgress);
    if (res.status < 200 || res.status >= 300) {
      console.error(`Upload to ${bucket} failed`, res.status, res.text);
      throw new ImageUploadError(uploadErrorMessage(res.status, res.text, { what, denied }), { code: `http_${res.status}` });
    }
    endActivity(id);
    return path;
  } catch (err) {
    const e = err instanceof ImageUploadError ? err : new ImageUploadError("Upload failed, try again.", { cause: err });
    endActivity(id, e);
    throw e;
  }
}

export const publicUrl = (bucket, path) => supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;

export const extensionFor = (type) =>
  ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" })[type] || "jpg";
