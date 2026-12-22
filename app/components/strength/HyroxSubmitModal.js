"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertIcon } from "@/app/components/CategoryIcon";
import { useAuth } from "@/app/lib/AuthContext";
import { supabase } from "@/app/lib/supabase";
import { MAX_VIDEO_MB } from "@/app/lib/strengthChallenges";
import { checkVideoFile, discardChallengeVideo, uploadChallengeVideo } from "@/app/lib/strengthClient";
import { MAX_PHOTO_BYTES, readPhoto } from "@/app/lib/readPhoto";
import { fileHash, imageDHash, videoDHash } from "@/app/lib/mediaFingerprint";
import { SETUP_TIPS, VIDEO_MAX_SECONDS, VIDEO_MIN_SECONDS, parseTenths } from "@/app/lib/hyroxTests";
import { divisionLabel } from "@/app/lib/leaderboardDivisions";
import { ProofCodeCard, codeReady, useProofCode } from "@/app/components/ProofCode";
import AttemptConfirm, { BestSoFar } from "@/app/components/strength/AttemptConfirm";
import { formatChallengeScore } from "@/app/lib/customChallenges";

// Submit a HYROX machine test result (app/lib/hyroxTests.js): setup tips first, then the one-time
// code (asked for as the form opens, valid 30 minutes; app/components/ProofCode.js), then the typed result, a photo of the final
// monitor screen and a 15–30 second video. The video is uploaded straight to Supabase Storage; the
// result API checks the code and the files (duplicate check).

export default function HyroxSubmitModal({ challenge, onClose, onSubmit }) {
  const { user } = useAuth();
  const forTime = challenge.lowerIsBetter;
  const proofCode = useProofCode(challenge.id);
  const [gender, setGender] = useState(undefined); // undefined: loading; null: not set
  const [value, setValue] = useState("");
  const [photo, setPhoto] = useState(null); // { url, fileHash, dHash }
  const [photoError, setPhotoError] = useState(null);
  const [video, setVideo] = useState(null); // { file, seconds, previewUrl, fileHash, dHash }
  const [videoError, setVideoError] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [status, setStatus] = useState("form"); // "form" | "compressing" | "uploading" | "saving"
  const [compressPct, setCompressPct] = useState(0);
  // Every attempt after the first asks first: only the best counts (challengeAttempts.js).
  const [confirming, setConfirming] = useState(false);
  const hasBest = challenge.myResult?.score != null;
  const [error, setError] = useState(null);

  // Gender only picks the Men/Women leaderboard view (display only): optional, so just a hint.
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
    inRange && Boolean(photo) && Boolean(video?.hashed) && agreed && codeReady(proofCode, true) && status === "form";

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

  const submit = (e) => {
    e.preventDefault();
    if (!canSubmit || !user) return;
    if (hasBest) setConfirming(true);
    else send();
  };

  const send = async () => {
    setConfirming(false);
    if (!canSubmit || !user) return;
    setError(null);
    setStatus("compressing");
    setCompressPct(0);
    const upload = await uploadChallengeVideo(user.id, challenge.id, video.file, {
      onStage: (stage, p) => {
        setStatus(stage);
        if (stage === "compressing") setCompressPct(Math.round((p || 0) * 100));
      },
    });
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
      proofKind: "display",
      proofCode: proofCode.code,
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
          <h3 className="text-base font-bold text-foreground">{hasBest ? "New Attempt" : "Submit Result"}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="-mt-3 text-xs text-muted-2">{challenge.title}</p>
        <BestSoFar challenge={challenge} format={(v) => formatChallengeScore(challenge, v)} />

        <div className="rounded-xl border border-border-subtle bg-background p-3 text-meta text-muted">
          <p className="mb-2 text-label uppercase text-muted-2">Setup tips</p>
          <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-3">
            {SETUP_TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </div>

        <ProofCodeCard proofCode={proofCode} use="video" />
        <p className="-mt-2 text-center text-meta text-muted-2">Have it in both: next to the monitor in the photo, and on screen or said out loud in the video.</p>

        {gender === null && (
          <p className="rounded-xl border border-border-subtle bg-background p-3 text-meta text-muted">
            Optional: set your gender and birth year in{" "}
            <Link href="/settings" className="font-semibold text-rival-red underline">
              Settings
            </Link>{" "}
            to show up in the Men/Women and age-group leaderboard views.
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
            {forTime ? "Your time (m:ss.t)" : `Your ${challenge.monitorUnit === "calories" ? "calories" : "meters"}`}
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
            <p className="mt-1 text-xs text-rival-red">{forTime ? "Enter a time like 7:32.4" : `Enter the ${challenge.monitorUnit === "calories" ? "calories" : "meters"} from the monitor`}</p>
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
          The top 3 overall are reviewed before placement points are paid. Photos and videos used before are flagged for review.
          Invalid results are removed, lose every point earned from this challenge, and cost 1 extra point. Only your best
          attempt counts, and each attempt needs a new code.
        </p>

        {error && <p className="text-center text-xs text-rival-red">{error}</p>}

        <button type="submit" disabled={!canSubmit} className="btn btn-primary w-full">
          {status === "compressing" ? `Compressing video… ${compressPct}%` : status === "uploading" ? "Uploading video…" : status === "saving" ? "Saving…" : hasBest ? "Submit Attempt" : "Submit Result"}
        </button>
      </form>
      {confirming && <AttemptConfirm onConfirm={send} onCancel={() => setConfirming(false)} />}
    </div>
  );
}
