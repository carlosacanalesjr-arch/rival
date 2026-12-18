"use client";

import { supabase } from "@/app/lib/supabase";

// Challenge pictures (Admin > Challenges builder): uploaded to the public challenge-images bucket
// (supabase/migrations/20270101000000_challenge_builder.sql; only the trainer can upload). Returns
// the public URL, or throws an Error with a message to show.
const BUCKET = "challenge-images";
let uploads = 0;

export async function uploadChallengeImage(blob, suffix = "") {
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  const path = `custom/${Date.now()}-${++uploads}${suffix}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false });
  if (error) {
    if (/bucket not found/i.test(error.message || "")) {
      throw new Error("Run the challenge builder migration first (it creates the challenge-images bucket).");
    }
    if (/row-level security|unauthorized|403/i.test(error.message || "")) throw new Error("Only the trainer account can upload challenge images.");
    throw new Error("Couldn't upload the image. Please try again.");
  }
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
