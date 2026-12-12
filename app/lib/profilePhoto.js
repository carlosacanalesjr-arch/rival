"use client";

import { supabase } from "@/app/lib/supabase";
import { AVATAR_BUCKET, AVATAR_EDGE } from "@/app/lib/avatar";

// Uploading and removing the signed-in member's profile photo (Settings). The database only
// lets a member write inside their own `<user id>/` folder and point avatar_path there.

const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

export class ProfilePhotoError extends Error {}

// profiles.avatar_path doesn't exist until 20261215000000_profile_photos.sql is run (Postgres
// "undefined column", or PostgREST not knowing the column).
export const isMissingAvatarColumn = (error) => ["42703", "PGRST204"].includes(error?.code);

// Center-crops an image file to an AVATAR_EDGE square and re-encodes it as JPEG.
function toSquareJpeg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(img.width, img.height);
      const edge = Math.min(AVATAR_EDGE, side);
      const canvas = document.createElement("canvas");
      canvas.width = edge;
      canvas.height = edge;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new ProfilePhotoError("Couldn't read that photo. Try another one."));
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, edge, edge);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new ProfilePhotoError("Couldn't read that photo. Try another one."))),
        "image/jpeg",
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ProfilePhotoError("Couldn't read that photo. Try a JPEG or PNG."));
    };
    img.src = url;
  });
}

export async function fetchAvatarPath(userId) {
  const { data, error } = await supabase.from("profiles").select("avatar_path").eq("id", userId).single();
  if (error) throw error;
  return data?.avatar_path || null;
}

// Uploads a new photo, points the profile at it, then removes the old file. Returns the new path.
export async function uploadProfilePhoto(userId, file, oldPath) {
  if (!file?.type?.startsWith("image/")) throw new ProfilePhotoError("Choose a photo (JPEG, PNG, or WebP).");
  if (file.size > MAX_SOURCE_BYTES) throw new ProfilePhotoError("That photo is too large. Try one under 15MB.");

  const blob = await toSquareJpeg(file);
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (uploadError) throw uploadError;

  const { error: updateError } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", userId);
  if (updateError) {
    supabase.storage.from(AVATAR_BUCKET).remove([path]).catch(() => {});
    throw updateError;
  }
  if (oldPath) supabase.storage.from(AVATAR_BUCKET).remove([oldPath]).catch(() => {});
  return path;
}

export async function removeProfilePhoto(userId, oldPath) {
  const { error } = await supabase.from("profiles").update({ avatar_path: null }).eq("id", userId);
  if (error) throw error;
  // Best effort: a leftover file only costs storage.
  if (oldPath) supabase.storage.from(AVATAR_BUCKET).remove([oldPath]).catch(() => {});
}
