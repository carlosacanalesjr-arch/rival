"use client";

// Fingerprints for duplicate photo/video detection on every submission (app/lib/challengeProof.js):
// a SHA-256 of the file itself (the same file used again) and a 64-bit difference hash of the
// picture (a near-identical image: re-saved, resized or screenshotted). The server checks them
// against every other submission (app/lib/server/proofStore.js). Best effort: anything that can't
// be read is just left out.

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function fileHash(file) {
  try {
    return await sha256Hex(await file.arrayBuffer());
  } catch {
    return null;
  }
}

// dHash: shrink to 9x8 grayscale, then one bit per pixel for "brighter than its right neighbor".
function dHash(source, width, height) {
  if (!width || !height) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 9;
  canvas.height = 8;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, 9, 8);
  const { data } = ctx.getImageData(0, 0, 9, 8);
  const gray = (x, y) => {
    const i = (y * 9 + x) * 4;
    return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  };
  let hex = "";
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (gray(x, y) > gray(x + 1, y) ? 1 : 0);
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export function imageDHash(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        resolve(dHash(img, img.naturalWidth, img.naturalHeight));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// A frame near the end of the video (where the monitor shows the result).
export function videoDHash(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    const done = (value) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 8000);
    video.onloadedmetadata = () => {
      video.currentTime = Number.isFinite(video.duration) ? Math.max(0, video.duration - 1) : 0;
    };
    video.onseeked = () => {
      clearTimeout(timer);
      try {
        done(dHash(video, video.videoWidth, video.videoHeight));
      } catch {
        done(null);
      }
    };
    video.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    video.src = url;
  });
}
