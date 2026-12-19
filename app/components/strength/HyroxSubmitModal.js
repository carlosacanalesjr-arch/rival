"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertIcon } from "@/app/components/CategoryIcon";
import { useAuth } from "@/app/lib/AuthContext";
import { authFetch } from "@/app/lib/authFetch";
import { supabase } from "@/app/lib/supabase";
import { MAX_VIDEO_MB } from "@/app/lib/strengthChallenges";
import { checkVideoFile, discardChallengeVideo, uploadChallengeVideo } from "@/app/lib/strengthClient";
import { MAX_PHOTO_BYTES, readPhoto } from "@/app/lib/readPhoto";
import { fileHash, imageDHash, videoDHash } from "@/app/lib/mediaFingerprint";
import { SETUP_TIPS, VIDEO_MAX_SECONDS, VIDEO_MIN_SECONDS, divisionLabel, parseTenths } from "@/app/lib/hyroxTests";

// Submit a HYROX machine test result (app/lib/hyroxTests.js): setup tips first, then the one-time
// code (asked for as the form opens, valid 30 minutes), then the typed result, a photo of the final
// monitor screen and a 15–30 second video. The video is uploaded straight to Supabase Storage; the
// result API checks the code, the files and the member's division.

function useCountdown(expiresAt) {
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!expiresAt) return undefined;
    const tick = () => setLeft(Math.max(0, Math.round((expiresAt - Date.now()) / 1000)));
    const id = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, [expiresAt]);
  return left;
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function HyroxSubmitModal({ challenge, onClose, onSubmit }) {
  const { user } = useAuth();
  const forTime = challenge.lowerIsBetter;
  const [code, setCode] = useState(null); // { code, expiresAt }
  const [codeError, setCodeError] = useState(null);
  const [gender, setGender] = useState(undefined); // undefined: loading; null: not set
  const [value, setValue] = useState("");
  const [photo, setPhoto] = useState(null); // { url, fileHash, dHash }
  const [photoError, setPhotoError] = useState(null);
  const [video, setVideo] = useState(null); // { file, seconds, previewUrl, fileHash, dHash }
  const [videoError, setVideoError] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [status, setStatus] = useState("form"); // "form" | "uploading" | "saving"
  const [error, setError] = useState(null);
  const left = useCountdown(code?.expiresAt);
  const expired = left === 0;

  const getCode = (fresh) =>
    authFetch(`/api/challenges/${challenge.id}/proof-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fresh }),
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!ok) throw new Error(data.error || "Couldn't get your code. Try again.");
        setCode({ code: data.code, expiresAt: data.expiresAt });
        setCodeError(null);
      })
      .catch((err) => setCodeError(err.message || "Couldn't get your code. Try again."));

  useEffect(() => {
    getCode(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the form opens
  }, []);

  // Gender picks the division: without it the server refuses the result, so say so up front.
  useEffect(() => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("sex")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data, error: readError }) => {
        // Can't tell (e.g. the column isn't there yet): don't block, the server has the last word.
        if (readError) setGender("unknown");
        else setGender(data?.sex === "male" || data?.sex === "female" ? data.sex : null);
      });
  }, [user]);

  const parsed = forTime ? parseTenths(value) : /^\d+$/.test(value.trim()) ? Number(value) : null;
  const inRange = parsed != null && parsed >= challenge.minScore && parsed <= challenge.maxScore;
  const canSubmit =
    inRange && Boolean(photo) && Boolean(video?.hashed) && agreed && Boolean(code) && !expired && gender !== null && status === "form";

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return setPhotoError("Choose an image file.");
    if (file.size > MAX_PHOTO_BYTES) return setPhotoError("Image is too large (max 15MB).");
    setPhotoError(null);
    try {
      const url = await readPhoto(file);
      const [hash, dhash] = await Promise.all([fileHash(file), imageDHash(url)]);
      setPhoto({ url, fileHash: hash, dHash: dhash });
    } catch {
      setPhotoError("Couldn't read that image. Try another one.");
    }
  };

  const handleVideo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setVideoError(null);
    const check = await checkVideoFile(file, VIDEO_MAX_SECONDS);
    if (check.error) return setVideoError(check.error);
    if (check.seconds < VIDEO_MIN_SECONDS - 0.5) {
      return setVideoError(`That video is ${Math.round(check.seconds)} seconds. It needs to be ${VIDEO_MIN_SECONDS}–${VIDEO_MAX_SECONDS} seconds.`);
    }
    if (video?.previewUrl) URL.revokeObjectURL(video.previewUrl);
    setVideo({ file, seconds: check.seconds, previewUrl: URL.createObjectURL(file), fileHash: null, dHash: null });
    // Fingerprints in the background; submit waits for them.
    Promise.all([fileHash(file), videoDHash(file)]).then(([hash, dhash]) =>
      setVideo((v) => (v?.file === file ? { ...v, fileHash: hash, dHash: dhash, hashed: true } : v))
    );
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit || !user) return;
    setError(null);
    setStatus("uploading");
    const upload = await uploadChallengeVideo(user.id, challenge.id, video.file);
    if (upload.error) {
      setError(upload.error);
      setStatus("form");
      return;
    }
    setStatus("saving");
    const message = await onSubmit(parsed, {
      videoPath: upload.path,
      videoSeconds: video.seconds,
      photoUrl: photo.url,
      proofCode: code.code,
      media: { photoFileHash: photo.fileHash, photoDHash: photo.dHash, videoFileHash: video.fileHash, videoDHash: video.dHash },
    });
    if (message) {
      discardChallengeVideo(upload.path);
      setError(message);
      setStatus("form");
      return;
    }
    if (video.previewUrl) URL.revokeObjectURL(video.previewUrl);
  };

  const fieldClass =
    "mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";
  const dropClass =
    "mt-2 flex h-20 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-subtle bg-background text-label uppercase text-muted-2 hover:border-border-strong hover:text-foreground-secondary";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center">
      <form
        onSubmit={submit}
        className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 sm:rounded-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Submit Result</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="-mt-3 text-xs text-muted-2">{challenge.title}</p>

        <div className="rounded-xl border border-border-subtle bg-background p-3 text-meta text-muted">
          <p className="mb-2 text-label uppercase text-muted-2">Setup tips</p>
          <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-3">
            {SETUP_TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-rival-red/40 bg-rival-red/5 p-3 text-center" data-testid="proof-code">
          <p className="text-label uppercase text-muted-2">Your code</p>
          {code ? (
            <>
              <p className={`mt-1 font-mono text-4xl font-black tracking-[0.3em] ${expired ? "text-muted-3 line-through" : "text-foreground"}`}>
                {code.code}
              </p>
              <p className="mt-1 text-meta text-muted">
                {expired
                  ? "This code has expired."
                  : left == null
                    ? "Valid for 30 minutes."
                    : `Show it on screen or say it in your video. Valid for ${mmss(left)}.`}
              </p>
              {expired && (
                <button type="button" onClick={() => getCode(true)} className="btn btn-secondary mt-2">
                  Get a new code
                </button>
              )}
            </>
          ) : codeError ? (
            <>
              <p className="mt-1 text-xs text-rival-red">{codeError}</p>
              <button type="button" onClick={() => getCode(false)} className="btn btn-secondary mt-2">
                Try again
              </button>
            </>
          ) : (
            <p className="mt-1 text-xs text-muted-2">Getting your code…</p>
          )}
        </div>

        {gender === null && (
          <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-meta text-foreground">
            Set your gender in{" "}
            <Link href="/settings" className="font-semibold text-rival-red underline">
              Settings
            </Link>{" "}
            first: it picks your division (Men or Women). Add your birth year there too to show up in your age group.
          </p>
        )}
        {(gender === "male" || gender === "female") && (
          <p className="text-meta text-muted-2">
            Division: <span className="font-semibold text-foreground">{divisionLabel(gender)}</span>{" "}
            <Link href="/settings" className="text-rival-red">
              Change
            </Link>
          </p>
        )}

        <div>
          <label className="text-xs font-medium text-muted" htmlFor="hyrox-result">
            {forTime ? "Your time (m:ss.t)" : "Your meters"}
          </label>
          <input
            id="hyrox-result"
            inputMode={forTime ? "text" : "numeric"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={forTime ? "e.g. 7:32.4" : "e.g. 165"}
            className={fieldClass}
          />
          {value.trim() && !inRange && (
            <p className="mt-1 text-xs text-rival-red">{forTime ? "Enter a time like 7:32.4" : "Enter the meters from the monitor"}</p>
          )}
        </div>

        <div>
          <p className="text-xs font-medium text-muted">
            Photo of the final monitor screen <span className="text-muted-3">(required)</span>
          </p>
          <input type="file" accept="image/*" id="hyrox-photo" className="hidden" onChange={handlePhoto} />
          {photo ? (
            <div className="mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- local data URL preview */}
              <img src={photo.url} alt="Monitor photo" className="max-h-40 w-full rounded-xl border border-border-subtle bg-background object-contain" />
              <label htmlFor="hyrox-photo" className="mt-1 inline-block cursor-pointer text-meta font-semibold text-rival-red">
                Choose a different photo
              </label>
            </div>
          ) : (
            <label htmlFor="hyrox-photo" className={dropClass}>
              Add photo
            </label>
          )}
          {photoError && <p className="mt-1 text-xs text-rival-red">{photoError}</p>}
        </div>

        <div>
          <p className="text-xs font-medium text-muted">
            Video{" "}
            <span className="text-muted-3">
              (required · {VIDEO_MIN_SECONDS}–{VIDEO_MAX_SECONDS} sec, {MAX_VIDEO_MB} MB)
            </span>
          </p>
          <input type="file" accept="video/mp4,video/quicktime,video/webm" id="hyrox-video" className="hidden" onChange={handleVideo} />
          {video ? (
            <div className="mt-2">
              <video src={video.previewUrl} controls playsInline className="max-h-48 w-full rounded-xl border border-border-subtle bg-black" />
              <label htmlFor="hyrox-video" className="mt-1 inline-block cursor-pointer text-meta font-semibold text-rival-red">
                Choose a different video · {Math.round(video.seconds)} sec
              </label>
            </div>
          ) : (
            <label htmlFor="hyrox-video" className={dropClass}>
              Add video
            </label>
          )}
          {videoError && <p className="mt-1 text-xs text-rival-red">{videoError}</p>}
        </div>

        <label className="flex items-start gap-2 text-meta text-muted">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 accent-rival-red" />
          My video shows me and the monitor at the end of the effort, my code is in it, and my result is accurate.
        </label>

        <p className="flex items-start gap-1.5 text-meta text-muted-2">
          <AlertIcon size={12} className="mt-px text-amber-400" />
          The top 3 in each division are reviewed before placement points are paid. Photos and videos used before are flagged for review.
          Invalid results are removed, lose every point earned from this challenge, and cost 1 extra point. A new submission replaces your
          previous one and needs a new code.
        </p>

        {error && <p className="text-center text-xs text-rival-red">{error}</p>}

        <button type="submit" disabled={!canSubmit} className="btn btn-primary w-full">
          {status === "uploading" ? "Uploading video…" : status === "saving" ? "Saving…" : "Submit Result"}
        </button>
      </form>
    </div>
  );
}
