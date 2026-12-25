"use client";

import { supabase } from "@/app/lib/supabase";
import { AVATAR_BUCKET } from "@/app/lib/avatar";
import { uploadToStorage } from "@/app/lib/imageUpload";

// Uploading and removing the signed-in member's profile photo (Settings). The database only
// lets a member write inside their own `<user id>/` folder and point avatar_path there.

export class ProfilePhotoError extends Error {}

// profiles.avatar_path doesn't exist until 20261215000000_profile_photos.sql is run (Postgres
// "undefined column", or PostgREST not knowing the column).
export const isMissingAvatarColumn = (error) => ["42703", "PGRST204"].includes(error?.code);

// The photo is cropped in PhotoCropEditor first; what's saved:
//   <user id>/<time>-<random>.jpg            the cropped AVATAR_EDGE square everyone sees
//   <user id>/original-<time>-<random>.jpg   a smaller copy of the original, to re-crop later
// and, in the member's own account data (user_metadata.avatarSource, which only they can read),
// where that original is and the crop: { path, crop }. Photos from before this have no original;
// "Adjust" then reopens the photo itself.

const randomName = (prefix = "") => `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
const ownPath = (userId, path) => typeof path === "string" && path.startsWith(`${userId}/`) && !path.includes("..");

// The saved original and crop for re-cropping, or null.
export async function fetchAvatarSource(userId) {
  const { data } = await supabase.auth.getUser();
  const source = data?.user?.user_metadata?.avatarSource;
  return source && ownPath(userId, source.path) ? source : null;
}

async function setAvatarSource(value) {
  const { error } = await supabase.auth.updateUser({ data: { avatarSource: value } });
  if (error) console.error("Couldn't save the photo's crop position", error);
}

// Saves a cropped photo. `original` is the newly chosen file (smaller copy) or null when only the
// crop of the saved original changed. Returns the new avatar path.
export async function saveProfilePhoto(userId, { blob, original, crop }, { oldPath, source }) {
  const path = `${userId}/${randomName()}`;
  await uploadToStorage(AVATAR_BUCKET, path, blob, { label: "Uploading profile photo", denied: "Your account can't upload photos here. Sign out and back in, then try again." });

  let originalPath = source?.path || null;
  if (original) {
    originalPath = `${userId}/${randomName("original-")}`;
    try {
      await uploadToStorage(AVATAR_BUCKET, originalPath, original, { label: "Saving original" });
    } catch (error) {
      // The photo still works without it; it just can't be re-cropped from the full original.
      console.error("Couldn't keep the original photo", error);
      originalPath = null;
    }
  }

  // .select() so an update that matched no row (or was filtered out by a policy) isn't taken
  // for a save: the photo has to be on the profile to show after a refresh.
  const { data: saved, error: updateError } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", userId).select("avatar_path");
  if (updateError || saved?.[0]?.avatar_path !== path) {
    const cleanup = [path, ...(original && originalPath ? [originalPath] : [])];
    supabase.storage.from(AVATAR_BUCKET).remove(cleanup).catch(() => {});
    console.error("Couldn't save the profile photo", updateError || "no profile row updated");
    throw new ProfilePhotoError(
      isMissingAvatarColumn(updateError) ? "Profile photos aren't set up yet. Run the profile photos migration in Supabase." : "Uploaded, but couldn't save it to your profile. Try again."
    );
  }

  await setAvatarSource(originalPath ? { path: originalPath, crop } : null);
  // Best effort: leftover files only cost storage.
  const stale = [];
  if (oldPath && oldPath !== path) stale.push(oldPath);
  if (original && source?.path && source.path !== originalPath) stale.push(source.path);
  if (stale.length) supabase.storage.from(AVATAR_BUCKET).remove(stale).catch(() => {});
  return path;
}

export async function fetchAvatarPath(userId) {
  const { data, error } = await supabase.from("profiles").select("avatar_path").eq("id", userId).single();
  if (error) throw error;
  return data?.avatar_path || null;
}

export async function removeProfilePhoto(userId, oldPath, source) {
  const { error } = await supabase.from("profiles").update({ avatar_path: null }).eq("id", userId);
  if (error) throw error;
  if (source) await setAvatarSource(null);
  // Best effort: leftover files only cost storage.
  const stale = [oldPath, source?.path].filter((p) => ownPath(userId, p));
  if (stale.length) supabase.storage.from(AVATAR_BUCKET).remove(stale).catch(() => {});
}
