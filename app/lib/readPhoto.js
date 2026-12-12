"use client";

// Raw file guard before downsizing; the upload itself is re-encoded to a ≤1600px JPEG below so it
// fits comfortably in server storage (the result API caps photos at ~1MB).
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const MAX_PHOTO_EDGE = 1600;

// Downscales an image file to a JPEG data URL. Falls back to the original file's data URL if the
// browser can't decode it into a canvas (the server then decides whether it's acceptable).
export function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const original = reader.result;
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(original);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => resolve(original);
      img.src = original;
    };
    reader.readAsDataURL(file);
  });
}
