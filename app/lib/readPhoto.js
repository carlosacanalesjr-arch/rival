"use client";

import { MAX_SOURCE_BYTES, blobToDataUrl, prepareImage, withPreparing } from "@/app/lib/imageUpload";

// Proof photos for challenge results go to our API as data URLs (the result routes take a JPEG,
// PNG, WebP or GIF data URL of at most ~1.4M characters). Any picked photo, an iPhone HEIC or a
// 48 MP original included, is converted and shrunk to fit: a JPEG of at most 1600px and ~1 MB.
// Throws an Error whose message can be shown as is (never sends the raw file).
export const MAX_PHOTO_BYTES = MAX_SOURCE_BYTES;
const PHOTO_EDGE = 1600;
const PHOTO_MAX_BYTES = 1_000_000; // base64 adds a third: stays under the API's 1.4M characters

export async function readPhoto(file) {
  const blob = await withPreparing("Preparing photo", () => prepareImage(file, { maxEdge: PHOTO_EDGE, maxBytes: PHOTO_MAX_BYTES }));
  return blobToDataUrl(blob);
}
