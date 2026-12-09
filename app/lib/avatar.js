// Profile photos (supabase/migrations/20261215000000_profile_photos.sql). No "use client", so the
// server (leaderboard API) and the app share it.
//
// profiles.avatar_path holds the object key in the public "avatars" bucket (`<user id>/<file>`);
// this turns it into the URL an <img> loads.
export const AVATAR_BUCKET = "avatars";
export const AVATAR_EDGE = 512; // uploads are center-cropped to a 512px square JPEG

const PATH_PATTERN = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,100}$/;

export function avatarUrl(path) {
  if (typeof path !== "string" || !PATH_PATTERN.test(path)) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`;
}
