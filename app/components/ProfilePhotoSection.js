"use client";

import { useEffect, useRef, useState } from "react";
import { avatarUrl, AVATAR_BUCKET, AVATAR_EDGE } from "@/app/lib/avatar";
import {
  fetchAvatarPath,
  fetchAvatarSource,
  saveProfilePhoto,
  removeProfilePhoto,
  isMissingAvatarColumn,
} from "@/app/lib/profilePhoto";
import { isAcceptedImage } from "@/app/lib/imageCrop";
import PhotoCropEditor from "@/app/components/PhotoCropEditor";

const initialsOf = (name) =>
  (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "?";

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

// Public URL of any file in the avatars bucket (the saved original, for re-cropping).
function bucketUrl(path) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return base && path ? `${base.replace(/\/$/, "")}/storage/v1/object/public/${AVATAR_BUCKET}/${path}` : null;
}

// How the photo will look on the profile and on a challenge leaderboard, while cropping.
function ProfilePreviews({ cropBox, name }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex flex-col items-center gap-1">
        {cropBox("h-16 w-16 rounded-full")}
        <span className="text-[10px] font-semibold uppercase tracking-wide text-white/60">Profile</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2">
          <span className="w-4 text-center text-xs font-bold text-white/70">1</span>
          <span className="rounded-full ring-2 ring-rival-red">{cropBox("h-9 w-9 rounded-full")}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name || "You"}</span>
          <span className="text-xs font-bold text-white/80">24.5 mi</span>
        </div>
        <span className="mt-1 block text-center text-[10px] font-semibold uppercase tracking-wide text-white/60">Leaderboard</span>
      </div>
    </div>
  );
}

// Settings: the member's profile photo, shown next to their name on challenge leaderboards.
// Choosing a photo opens the crop editor (circle); "Adjust" reopens it on the saved original.
export default function ProfilePhotoSection({ user }) {
  const inputRef = useRef(null);
  const [path, setPath] = useState(null);
  const [source, setSource] = useState(null); // { path, crop } of the saved original
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // { source: File | url, crop }
  // Hidden until the profile photos SQL is run.
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchAvatarPath(user.id), fetchAvatarSource(user.id).catch(() => null)])
      .then(([p, s]) => {
        if (cancelled) return;
        setPath(p);
        setSource(p ? s : null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isMissingAvatarColumn(err)) return setUnavailable(true);
        console.error("Failed to load profile photo:", err);
        setError("Couldn't load your profile photo right now.");
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    if (!isAcceptedImage(file)) return setError("Choose a photo (JPEG, PNG, or WebP).");
    if (file.size > MAX_SOURCE_BYTES) return setError("That photo is too large. Try one under 25MB.");
    setEditing({ source: file, crop: null });
  };

  const adjust = () => {
    setError("");
    const original = source ? bucketUrl(source.path) : null;
    setEditing(original ? { source: original, crop: source.crop } : { source: avatarUrl(path), crop: null });
  };

  const handleSave = async (result) => {
    const newPath = await saveProfilePhoto(user.id, result, { oldPath: path, source });
    setPath(newPath);
    setSource(await fetchAvatarSource(user.id).catch(() => null));
    setEditing(null);
  };

  const handleRemove = async () => {
    setError("");
    setBusy(true);
    try {
      await removeProfilePhoto(user.id, path, source);
      setPath(null);
      setSource(null);
    } catch (err) {
      console.error("Profile photo removal failed:", err);
      setError("Couldn't remove your photo. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (unavailable) return null;
  const src = avatarUrl(path);
  return (
    <section>
      <h2 className="text-lg font-extrabold text-foreground">Profile Photo</h2>
      <p className="mt-1 text-sm text-muted-2">Shown next to your name on challenge leaderboards.</p>
      <div className="mt-4 flex items-center gap-4">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-raised text-lg font-bold text-foreground">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- runtime user upload from Supabase Storage
            <img src={src} alt="Your profile photo" className="h-full w-full object-cover" />
          ) : (
            initialsOf(user.firstName)
          )}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={loading || busy}
            className="min-h-11 rounded-full border border-border-subtle px-4 text-sm font-bold text-foreground transition hover:border-border-strong disabled:opacity-40"
          >
            {src ? "Change photo" : "Add photo"}
          </button>
          {src && (
            <button
              type="button"
              onClick={adjust}
              disabled={busy}
              className="min-h-11 rounded-full border border-border-subtle px-4 text-sm font-bold text-foreground transition hover:border-border-strong disabled:opacity-40"
            >
              Adjust
            </button>
          )}
          {src && (
            <button
              type="button"
              onClick={handleRemove}
              disabled={busy}
              className="min-h-11 rounded-full px-4 text-sm font-bold text-muted-2 transition hover:text-rival-red disabled:opacity-40"
            >
              {busy ? "Removing…" : "Remove"}
            </button>
          )}
        </div>
        <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
      </div>
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
      {editing && (
        <PhotoCropEditor
          title="Profile photo"
          source={editing.source}
          initialCrop={editing.crop}
          aspect={1}
          shape="circle"
          outputWidth={AVATAR_EDGE}
          previews={({ cropBox }) => <ProfilePreviews cropBox={cropBox} name={user.firstName} />}
          onCancel={() => setEditing(null)}
          onSave={handleSave}
        />
      )}
    </section>
  );
}
