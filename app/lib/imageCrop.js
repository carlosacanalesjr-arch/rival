"use client";

// Crop math and image encoding for PhotoCropEditor (app/components/PhotoCropEditor.js).
//
// A crop is { x, y, zoom }:
//   x, y   the point of the original image at the centre of the crop, as fractions (0–1) of its
//          width and height
//   zoom   1 = the largest crop of the spot's shape that fits the image; 2 = half that size; …
// It doesn't depend on screen or output size, so it can be saved next to the original and the
// editor reopened on it later (see each spot's save code).

import { decodeImage, isImageFile } from "@/app/lib/imageUpload";

export const MAX_ZOOM = 4;
export const DEFAULT_CROP = { x: 0.5, y: 0.5, zoom: 1 };
const ORIGINAL_EDGE = 2048; // originals kept for re-cropping are scaled down to this
const ORIGINAL_MAX_BYTES = 1.9 * 1024 * 1024; // under the smallest bucket limit (avatars, 2 MB)

export class ImageCropError extends Error {}

// JPG, PNG, WebP, HEIC/HEIF (iPhone), GIF, AVIF; see app/lib/imageUpload.js.
export const isAcceptedImage = isImageFile;

// The crop rectangle in image pixels for a shape of `aspect` (width / height).
export function cropRect(natural, aspect, crop) {
  const { w, h } = natural;
  const z = Math.min(Math.max(crop?.zoom || 1, 1), MAX_ZOOM);
  let sw;
  let sh;
  if (w / h > aspect) {
    sh = h / z;
    sw = sh * aspect;
  } else {
    sw = w / z;
    sh = sw / aspect;
  }
  const cx = Math.min(Math.max((crop?.x ?? 0.5) * w, sw / 2), w - sw / 2);
  const cy = Math.min(Math.max((crop?.y ?? 0.5) * h, sh / 2), h - sh / 2);
  return { sx: cx - sw / 2, sy: cy - sh / 2, sw, sh };
}

// Keeps the crop inside the image and zoom within range.
export function clampCrop(natural, aspect, crop) {
  const zoom = Math.min(Math.max(crop.zoom || 1, 1), MAX_ZOOM);
  const r = cropRect(natural, aspect, { ...crop, zoom });
  return { x: (r.sx + r.sw / 2) / natural.w, y: (r.sy + r.sh / 2) / natural.h, zoom };
}

// Valid saved crop or null (anything read back from storage goes through this).
export function readCrop(value) {
  if (!value || typeof value !== "object") return null;
  const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const x = n(value.x);
  const y = n(value.y);
  const zoom = n(value.zoom);
  if (x === null || y === null || zoom === null) return null;
  return { x: Math.min(Math.max(x, 0), 1), y: Math.min(Math.max(y, 0), 1), zoom: Math.min(Math.max(zoom, 1), MAX_ZOOM) };
}

// Style for an <img> inside a box of the same aspect, showing exactly the crop (for previews of
// any size, without re-encoding).
export function previewImageStyle(natural, aspect, crop) {
  const r = cropRect(natural, aspect, crop);
  return {
    position: "absolute",
    maxWidth: "none",
    width: `${(natural.w / r.sw) * 100}%`,
    height: `${(natural.h / r.sh) * 100}%`,
    left: `${(-r.sx / r.sw) * 100}%`,
    top: `${(-r.sy / r.sh) * 100}%`,
  };
}

// Loads an image (a File/Blob, or a URL) for drawing on a canvas. A picked HEIC photo the browser
// can't show (Chrome, Android) is converted to JPEG first.
export async function loadImage(source) {
  if (typeof source !== "string") {
    try {
      const { img, url, natural } = await decodeImage(source);
      return { img, natural, objectUrl: url, src: url };
    } catch (err) {
      throw new ImageCropError(err.message || "Couldn't open that image. Try a JPG or PNG.");
    }
  }
  return new Promise((resolve, reject) => {
    const objectUrl = null;
    const img = new Image();
    // Saved images live in public Supabase buckets, which allow cross-origin reads; without
    // this the canvas would be "tainted" and couldn't be saved.
    if (!objectUrl && !source.startsWith("data:") && !source.startsWith("blob:")) img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve({ img, natural: { w: img.naturalWidth, h: img.naturalHeight }, objectUrl, src: objectUrl || source });
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new ImageCropError("Couldn't open that image. Try a JPG or PNG."));
    };
    img.src = objectUrl || source;
  });
}

function toBlob(canvas, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageCropError("Couldn't save the image. Try another one."))),
      "image/jpeg",
      quality
    )
  );
}

function drawToCanvas(img, sx, sy, sw, sh, outW, outH) {
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageCropError("Couldn't save the image. Try another one.");
  // JPEG has no transparency: transparent parts (PNG logos, product cut-outs) become white, not black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  return canvas;
}

// The cropped image as a JPEG, `outputWidth` wide (never upscaled past the original's pixels, which
// would only add bytes, not detail).
export async function renderCrop(img, natural, aspect, crop, outputWidth) {
  const r = cropRect(natural, aspect, crop);
  const outW = Math.max(1, Math.round(Math.min(outputWidth, r.sw)));
  const outH = Math.max(1, Math.round(outW / aspect));
  return toBlob(drawToCanvas(img, r.sx, r.sy, r.sw, r.sh, outW, outH), 0.85);
}

// The original, kept so the crop can be changed later: scaled down to ORIGINAL_EDGE and saved as
// JPEG, smaller still if needed to fit the storage limit.
export async function shrinkOriginal(img, natural) {
  let edge = Math.min(ORIGINAL_EDGE, Math.max(natural.w, natural.h));
  for (let attempt = 0; attempt < 4; attempt++) {
    const s = edge / Math.max(natural.w, natural.h);
    const w = Math.max(1, Math.round(natural.w * s));
    const h = Math.max(1, Math.round(natural.h * s));
    const blob = await toBlob(drawToCanvas(img, 0, 0, natural.w, natural.h, w, h), attempt === 0 ? 0.88 : 0.8);
    if (blob.size <= ORIGINAL_MAX_BYTES) return blob;
    edge = Math.round(edge * 0.75);
  }
  throw new ImageCropError("That image is too large to keep. Try a smaller one.");
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new ImageCropError("Couldn't read the image."));
    reader.readAsDataURL(blob);
  });
}
