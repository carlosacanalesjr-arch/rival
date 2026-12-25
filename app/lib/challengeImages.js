"use client";

import { uploadToStorage } from "@/app/lib/imageUpload";
import { supabase } from "@/app/lib/supabase";

// Challenge pictures (Admin > Challenges builder): uploaded to the public challenge-images bucket
// (supabase/migrations/20270101000000_challenge_builder.sql; only the trainer can upload). Returns
// the public URL, or throws an Error with a message to show.
const BUCKET = "challenge-images";
let uploads = 0;

export async function uploadChallengeImage(blob, suffix = "") {
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  const path = `custom/${Date.now()}-${++uploads}${suffix}.${ext}`;
  await uploadToStorage(BUCKET, path, blob, { label: suffix ? "Saving original" : "Uploading image", denied: "Only the trainer account can upload challenge images." });
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
