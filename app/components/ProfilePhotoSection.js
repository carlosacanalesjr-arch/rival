"use client";

import { useEffect, useRef, useState } from "react";
import { avatarUrl } from "@/app/lib/avatar";
import {
  fetchAvatarPath,
  uploadProfilePhoto,
  removeProfilePhoto,
  ProfilePhotoError,
  isMissingAvatarColumn,
} from "@/app/lib/profilePhoto";

const initialsOf = (name) =>
  (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "?";

// Settings: the member's profile photo, shown next to their name on challenge leaderboards.
export default function ProfilePhotoSection({ user }) {
  const inputRef = useRef(null);
  const [path, setPath] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Hidden until the profile photos SQL is run.
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAvatarPath(user.id)
      .then((p) => !cancelled && setPath(p))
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

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      setPath(await uploadProfilePhoto(user.id, file, path));
    } catch (err) {
      console.error("Profile photo upload failed:", err);
      setError(err instanceof ProfilePhotoError ? err.message : "Couldn't save your photo. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setError("");
    setBusy(true);
    try {
      await removeProfilePhoto(user.id, path);
      setPath(null);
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
            {busy ? "Saving…" : src ? "Change photo" : "Add photo"}
          </button>
          {src && (
            <button
              type="button"
              onClick={handleRemove}
              disabled={busy}
              className="min-h-11 rounded-full px-4 text-sm font-bold text-muted-2 transition hover:text-rival-red disabled:opacity-40"
            >
              Remove
            </button>
          )}
        </div>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFile} />
      </div>
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
    </section>
  );
}
