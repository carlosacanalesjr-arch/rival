"use client";

import { useState } from "react";
import { AlertIcon } from "@/app/components/CategoryIcon";
import { useAuth } from "@/app/lib/AuthContext";
import { MAX_VIDEO_MB, MAX_VIDEO_SECONDS, VIDEO_RULES } from "@/app/lib/strengthChallenges";
import { checkVideoFile, discardChallengeVideo, uploadChallengeVideo } from "@/app/lib/strengthClient";
import { formatChallengeScore, parseTime, unitInfo } from "@/app/lib/customChallenges";
import { fileHash, videoDHash } from "@/app/lib/mediaFingerprint";
import MovementStandard from "@/app/components/strength/MovementStandard";
import EquipmentStandard, { hasEquipmentStandard } from "@/app/components/strength/EquipmentStandard";
import { ProofCodeCard, codeReady, useProofCode } from "@/app/components/ProofCode";
import AttemptConfirm, { BestSoFar } from "@/app/components/strength/AttemptConfirm";

// Submit a result to a competitive Strength challenge: the push-up count plus a video, uploaded
// straight to Supabase Storage, then sent to the result API (which checks the file is there, the
// one-time code shown or said in the video, and the duplicate check).

export function VideoRules({ challenge }) {
  return (
    <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
      {challenge.seconds ? (
        <li>Set a {challenge.seconds}-second timer. Only reps finished before it ends count.</li>
      ) : (
        <li>Film the whole effort, start to finish, with nothing cut out.</li>
      )}
      {challenge.custom && challenge.videoMaxSeconds && <li>Videos can be up to {challenge.videoMaxSeconds} seconds long.</li>}
      {/* Tests with their own video limit (DEKA) say it in their standard instead. */}
      {(challenge.custom || !challenge.videoMaxSeconds ? VIDEO_RULES : VIDEO_RULES.slice(0, -1)).map((rule) => (
        <li key={rule}>{rule}</li>
      ))}
      {(challenge.standard || []).map((rule) => (
        <li key={rule}>{rule}</li>
      ))}
    </ul>
  );
}

export function VideoLightbox({ url, onClose }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4" onClick={onClose} role="dialog" aria-modal="true">
      <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 text-foreground">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
        </svg>
      </button>
      <video
        src={url}
        controls
        autoPlay
        playsInline
        onClick={(e) => e.stopPropagation()}
        className="max-h-full max-w-full rounded-lg"
      />
    </div>
  );
}

export default function CompetitiveSubmitModal({ challenge, onClose, onSubmit }) {
  const { user } = useAuth();
  const [count, setCount] = useState("");
  const [file, setFile] = useState(null);
  const [seconds, setSeconds] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [status, setStatus] = useState("form"); // "form" | "compressing" | "uploading" | "saving"
  const [compressPct, setCompressPct] = useState(0);
  // Every attempt after the first asks first: only the best counts (challengeAttempts.js).
  const [confirming, setConfirming] = useState(false);
  const hasBest = challenge.myResult?.score != null;
  const [error, setError] = useState(null);
  const [media, setMedia] = useState(null); // duplicate-check fingerprints of the chosen video
  const proofCode = useProofCode(challenge.id);

  // Custom challenges (Admin > Challenges): any unit, a time ("12:34"), and their own video length.
  const timeMode = challenge.scoreFormat === "time";
  const unit = challenge.custom && !timeMode ? unitInfo(challenge.unit) : null;
  const maxScore = challenge.custom ? challenge.maxScore || 100_000 : challenge.maxScore || 500;
  const videoMax = Math.min(MAX_VIDEO_SECONDS, challenge.videoMaxSeconds || MAX_VIDEO_SECONDS);
  const parsed = timeMode
    ? parseTime(count)
    : unit?.decimals
      ? /^\d+(\.\d{1,2})?$/.test(count.trim()) ? Number(count) : null
      : /^\d+$/.test(count.trim()) ? Number(count) : null;
  const canSubmit = parsed != null && (!timeMode || parsed > 0) && parsed <= maxScore && Boolean(file) && media?.file === file && agreed && codeReady(proofCode, true) && status === "form";
  const countLabel = timeMode
    ? "Your time (h:mm:ss or mm:ss)"
    : unit
      ? `${unit.label}${challenge.seconds ? ` in ${challenge.seconds} seconds` : ""}`
      : challenge.unit === "reps" || challenge.maxRepTest
        ? `${challenge.maxRepTest ? challenge.unit.replace(/^./, (c) => c.toUpperCase()) : "Reps"} in ${challenge.seconds === 60 ? "1 minute" : `${challenge.seconds} seconds`}`
        : `Push-ups in ${challenge.seconds} seconds`;

  const handleFile = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setFileError(null);
    const check = await checkVideoFile(picked, videoMax);
    if (check.error) {
      setFileError(check.error);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    setSeconds(check.seconds);
    setPreviewUrl(URL.createObjectURL(picked));
    setMedia(null);
    // Fingerprints in the background (best effort); submit waits for them.
    Promise.all([fileHash(picked).catch(() => null), videoDHash(picked).catch(() => null)]).then(([hash, dhash]) =>
      setMedia({ videoFileHash: hash || undefined, videoDHash: dhash || undefined, file: picked })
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
    const upload = await uploadChallengeVideo(user.id, challenge.id, file, {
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
      videoSeconds: seconds,
      proofCode: proofCode.code,
      media: { videoFileHash: media.videoFileHash, videoDHash: media.videoDHash },
    });
    if (message) {
      // Not saved: don't leave the file behind.
      discardChallengeVideo(upload.path);
      setError(message);
      setStatus("form");
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  };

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

        {hasEquipmentStandard(challenge) && (
          <div className="rounded-xl border border-border-subtle bg-background p-3 text-meta text-muted">
            <p className="mb-2 text-label uppercase text-muted-2">{challenge.divisionStandards ? "Your division's standard" : "Equipment"}</p>
            <EquipmentStandard challenge={challenge} division={challenge.myResult?.competitionDivision} />
          </div>
        )}
        {challenge.settingsGroup && (
          <div className="rounded-xl border border-border-subtle bg-background p-3 text-meta text-muted">
            <p className="mb-2 text-label uppercase text-muted-2">Movement standard</p>
            <MovementStandard challenge={challenge} compact />
          </div>
        )}

        <div className="rounded-xl border border-border-subtle bg-background p-3 text-meta text-muted">
          <p className="mb-2 text-label uppercase text-muted-2">Video rules</p>
          <VideoRules challenge={challenge} />
        </div>

        <ProofCodeCard proofCode={proofCode} use="video" />

        {challenge.safetyNote && (
          <p className="flex items-start gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-meta text-amber-200" data-testid="safety-note">
            <AlertIcon size={12} className="mt-px text-amber-400" />
            {challenge.safetyNote}
          </p>
        )}

        <div>
          <label className="text-xs font-medium text-muted" htmlFor="pushup-count">
            {countLabel}
          </label>
          <input
            id="pushup-count"
            inputMode={timeMode ? "text" : unit?.decimals ? "decimal" : "numeric"}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            placeholder={timeMode ? "e.g. 4:35" : "e.g. 32"}
            className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
          />
        </div>

        <div>
          <p className="text-xs font-medium text-muted">
            Video <span className="text-muted-3">(required · up to {videoMax} sec, {MAX_VIDEO_MB} MB)</span>
          </p>
          <input type="file" accept="video/mp4,video/quicktime,video/webm" id="result-video" className="hidden" onChange={handleFile} />
          {previewUrl ? (
            <div className="mt-2">
              <video src={previewUrl} controls playsInline className="max-h-48 w-full rounded-xl border border-border-subtle bg-black" />
              <label htmlFor="result-video" className="mt-1 inline-block cursor-pointer text-meta font-semibold text-rival-red">
                Choose a different video · {Math.round(seconds)} sec
              </label>
            </div>
          ) : (
            <label
              htmlFor="result-video"
              className="mt-2 flex h-24 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-subtle bg-background text-label uppercase text-muted-2 hover:border-border-strong hover:text-foreground-secondary"
            >
              Add video
            </label>
          )}
          {fileError && <p className="mt-1 text-xs text-rival-red">{fileError}</p>}
        </div>

        <label className="flex items-start gap-2 text-meta text-muted">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 accent-rival-red" />
          My video follows the rules above, shows or says my code, and my {timeMode ? "time is" : "count is"} accurate.
        </label>

        <p className="flex items-start gap-1.5 text-meta text-muted-2">
          <AlertIcon size={12} className="mt-px text-amber-400" />
          {!challenge.custom || (challenge.reviewTop3 && challenge.placementsEnabled)
            ? "The top 3 are reviewed before placement points are paid. "
            : ""}
          {!challenge.custom || challenge.pointsEnabled
            ? "Invalid results are removed, lose every point earned from this challenge, and cost 1 extra point. "
            : "Invalid results are removed. "}
          Videos used before are flagged for review. Only your best attempt counts, and each attempt needs a new code.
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

