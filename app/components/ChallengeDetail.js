"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useChallenges, useChallengeLeaderboard } from "@/app/lib/ChallengesContext";
import { analyzePhoto, valuesMatch } from "@/app/lib/photoVerification";
import { formatCompactDistance } from "@/app/lib/formatDistance";
import { CheckIcon, AlertIcon, FlagIcon } from "@/app/components/CategoryIcon";
import { useAuth } from "@/app/lib/AuthContext";
import { submitFlag, useMyFlags } from "@/app/lib/challengeFlags";
import { FLAG_REASONS, resultKey } from "@/app/lib/challengeFlagReasons";

// Raw file guard before downsizing; the upload itself is re-encoded to a ≤1600px JPEG below so it
// fits comfortably in server storage (the result API caps photos at ~1MB).
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_PHOTO_EDGE = 1600;

// Downscales an image file to a JPEG data URL. Falls back to the original file's data URL if the
// browser can't decode it into a canvas (the server then decides whether it's acceptable).
function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const original = reader.result;
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(original);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => resolve(original);
      img.src = original;
    };
    reader.readAsDataURL(file);
  });
}

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path
        d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="14" r="3.5" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function InfoTile({ label, value }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted-2">{label}</p>
      <p className="mt-1 text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

function DetailSection({ title, children }) {
  return (
    <div className="mt-4">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">{title}</p>
      <div className="mt-1.5 text-sm leading-relaxed text-muted">{children}</div>
    </div>
  );
}

function StatusPill({ verification }) {
  if (verification === "confirmed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
        <CheckIcon size={10} /> Confirmed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">
      <AlertIcon size={10} /> Needs Review
    </span>
  );
}

// Full-screen tap-to-view for a submission's attached proof photo.
function PhotoLightbox({ photoUrl, onClose }) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 text-foreground">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
        </svg>
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- runtime data URL, not a static asset */}
      <img src={photoUrl} alt="Submission proof" className="max-h-full max-w-full rounded-lg object-contain" />
    </div>
  );
}

function SubmitResultModal({ challenge, onClose, onSubmit }) {
  const [step, setStep] = useState("form"); // "form" | "analyzing" | "result"
  const [value, setValue] = useState("");
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoError, setPhotoError] = useState(null);
  const [analysis, setAnalysis] = useState(null); // { detectedValue, verification }
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setPhotoError("Choose an image file.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setPhotoError("Image is too large (max 15MB).");
      return;
    }
    setPhotoError(null);
    readPhoto(file)
      .then(setPhotoUrl)
      .catch(() => setPhotoError("Couldn't read that image. Try another one."));
  };

  const canSubmit = value.trim().length > 0 && !Number.isNaN(parseFloat(value)) && Boolean(photoUrl);

  const runAnalysis = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setStep("analyzing");
    // TODO(real API): analyzePhoto is a mock — see app/lib/photoVerification.js for what a
    // real vision/OCR integration needs to replace here.
    const { detectedValue } = await analyzePhoto(photoUrl);
    const entered = parseFloat(value);
    const verification = valuesMatch(entered, detectedValue) ? "confirmed" : "needs_review";
    setAnalysis({ detectedValue, verification });
    setStep("result");
  };

  const finalize = async () => {
    const entered = parseFloat(value);
    setSaving(true);
    setSaveError(null);
    const error = await onSubmit(entered, {
      photoUrl,
      verification: analysis.verification,
      detectedValue: analysis.detectedValue,
    });
    // onSubmit closes the modal on success; on failure it returns the message to show.
    if (error) {
      setSaveError(error);
      setSaving(false);
    }
  };

  const tryAgain = () => {
    setPhotoUrl(null);
    setAnalysis(null);
    setStep("form");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center">
      <div className="w-full max-w-md rounded-t-2xl border border-border-subtle bg-surface p-5 sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Submit Result</h3>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="mt-1 text-xs text-muted-2">{challenge.title}</p>

        {step === "form" && (
          <form onSubmit={runAnalysis} className="mt-4 space-y-4">
            <div>
              <label className="text-xs font-medium text-muted" htmlFor="result-value">
                Your result ({challenge.unit})
              </label>
              <input
                id="result-value"
                autoFocus
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="e.g. 12.4"
                className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-muted">
                Proof photo <span className="text-muted-3">(required)</span>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-2">
                A photo or screenshot of your app, watch, or machine display showing your result.
              </p>
              <input type="file" accept="image/*" id="proof-photo" className="hidden" onChange={handleFile} />
              {photoUrl ? (
                <label
                  htmlFor="proof-photo"
                  className="mt-2 block cursor-pointer overflow-hidden rounded-xl border border-border-subtle"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- runtime data URL, not a static asset */}
                  <img src={photoUrl} alt="Proof preview" className="h-40 w-full object-cover" />
                </label>
              ) : (
                <label
                  htmlFor="proof-photo"
                  className="mt-2 flex h-24 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-subtle bg-background text-muted-2 hover:border-border-strong hover:text-foreground-secondary"
                >
                  <CameraIcon />
                  <span className="text-[11px] font-semibold uppercase tracking-wide">Add photo</span>
                </label>
              )}
              {photoError && <p className="mt-1 text-xs text-rival-red">{photoError}</p>}
            </div>

            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-2">
              <AlertIcon size={12} className="mt-px text-amber-400" />
              By submitting, you confirm this result is accurate. Invalid results are removed, lose every point earned
              from this challenge, and cost 1 extra point.
            </p>

            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white disabled:opacity-40"
            >
              SUBMIT
            </button>
          </form>
        )}

        {step === "analyzing" && (
          <div className="mt-8 flex flex-col items-center gap-3 pb-4 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-border-subtle border-t-rival-red" />
            <p className="text-sm text-muted">Analyzing your photo…</p>
          </div>
        )}

        {step === "result" && analysis && (
          <div className="mt-4">
            {analysis.verification === "confirmed" ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-center">
                <p className="flex items-center justify-center gap-1.5 text-sm font-bold text-emerald-400">
                  <CheckIcon size={14} /> Confirmed
                </p>
                <p className="mt-1 text-xs text-muted">
                  Your photo shows about {analysis.detectedValue} {challenge.unit}, matching your entry of {value}{" "}
                  {challenge.unit}.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-center">
                <p className="flex items-center justify-center gap-1.5 text-sm font-bold text-amber-400">
                  <AlertIcon size={14} /> Needs Review
                </p>
                <p className="mt-1 text-xs text-muted">
                  {analysis.detectedValue == null
                    ? "We couldn't read a distance from this photo. It'll be flagged for manual review."
                    : `We couldn't confirm this matches your photo. You entered ${value} ${challenge.unit}, but the photo appears to show about ${analysis.detectedValue} ${challenge.unit}.`}
                </p>
              </div>
            )}

            {saveError && <p className="mt-3 text-center text-xs text-rival-red">{saveError}</p>}

            <div className="mt-4 flex gap-2">
              {analysis.verification !== "confirmed" && (
                <button
                  onClick={tryAgain}
                  className="flex-1 rounded-full border border-border-subtle py-3 text-sm font-bold text-foreground hover:bg-surface-raised"
                >
                  Try Again
                </button>
              )}
              <button
                onClick={finalize}
                disabled={saving}
                className="flex-1 rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white hover:bg-red-600 disabled:opacity-60"
              >
                {saving ? "Saving…" : analysis.verification === "confirmed" ? "Done" : "Submit for Review"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Report one leaderboard result for admin review. One flag per member per result — the server
// enforces that too, and a 409 here is treated the same as a successful flag.
function FlagResultModal({ challenge, entry, user, onClose, onFlagged }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("form"); // "form" | "sending" | "done"
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason) return;
    setStatus("sending");
    setError(null);
    const result = await submitFlag(
      { challengeId: challenge.id, entryId: entry.id, reason, note: reason === "Other" ? note : null },
      user
    );
    if (result.ok || result.alreadyFlagged) {
      onFlagged();
      setStatus("done");
    } else {
      setError(result.error);
      setStatus("form");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="flag-result-title"
      onClick={onClose}
    >
      <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        {status === "done" ? (
          <div className="py-2 text-center">
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
              <CheckIcon size={18} />
            </span>
            <p className="mt-3 text-sm font-semibold text-foreground">Thanks — this result will be reviewed.</p>
            <button
              autoFocus
              onClick={onClose}
              className="mt-5 w-full rounded-full bg-rival-red py-3 text-sm font-bold text-white hover:bg-red-600"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="flex items-center justify-between">
              <h3 id="flag-result-title" className="flex items-center gap-2 text-base font-bold text-foreground">
                <FlagIcon size={16} className="text-rival-red" /> Flag result
              </h3>
              <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <p className="mt-1 text-xs text-muted-2">
              {entry.name} · {entry.score.toLocaleString()} {challenge.unit}
            </p>

            <label htmlFor="flag-reason" className="mt-4 block text-xs font-medium text-muted">
              Reason
            </label>
            <select
              id="flag-reason"
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground focus:border-rival-red focus:outline-none"
            >
              <option value="" disabled>
                Select a reason
              </option>
              {FLAG_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {reason === "Other" && (
              <>
                <label htmlFor="flag-note" className="mt-3 block text-xs font-medium text-muted">
                  Note <span className="text-muted-3">(optional)</span>
                </label>
                <textarea
                  id="flag-note"
                  rows={3}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="What doesn't look right?"
                  className="mt-1.5 w-full resize-none rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
                />
              </>
            )}

            {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}

            <button
              type="submit"
              disabled={!reason || status === "sending"}
              className="mt-5 w-full rounded-full bg-rival-red py-3 text-sm font-bold text-white hover:bg-red-600 disabled:opacity-40"
            >
              {status === "sending" ? "Submitting…" : "Submit Flag"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function LeaveChallengeModal({ pointsEarned, onCancel, onLeave }) {
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState(null);
  const handleLeave = async () => {
    setLeaving(true);
    setError(null);
    const message = await onLeave();
    if (message) {
      setError(message);
      setLeaving(false);
    }
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-challenge-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="leave-challenge-title" className="text-base font-bold text-foreground">
          Leave challenge?
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Are you sure you want to leave this challenge? Your progress and any submitted results for this challenge
          will be removed.
        </p>
        {pointsEarned > 0 && (
          <p className="mt-2 text-sm font-semibold text-foreground-secondary">
            You&apos;ll also lose the {pointsEarned} point{pointsEarned === 1 ? "" : "s"} you earned from it.
          </p>
        )}
        {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
        <div className="mt-5 flex gap-2">
          <button
            autoFocus
            onClick={onCancel}
            className="flex-1 rounded-full border border-border-subtle py-3 text-sm font-bold text-foreground hover:bg-surface-raised"
          >
            Cancel
          </button>
          <button
            onClick={handleLeave}
            disabled={leaving}
            className="flex-1 rounded-full bg-rival-red py-3 text-sm font-bold text-white hover:bg-red-600 disabled:opacity-60"
          >
            {leaving ? "Leaving…" : "Leave"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ChallengeDetail({ id, openSubmit = false }) {
  const router = useRouter();
  const { challenges, loaded, joinChallenge, leaveChallenge, submitResult } = useChallenges();
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [flagTarget, setFlagTarget] = useState(null);
  const { user } = useAuth();
  const { flaggedKeys, markFlagged } = useMyFlags();
  // Arriving via a card's "Submit Results" button (`?submit=1`) opens the submit screen right away.
  const [showModal, setShowModal] = useState(openSubmit);
  const [toast, setToast] = useState(null); // { text, tone: "red" | "neutral" }
  const [joinError, setJoinError] = useState(null);
  const [joining, setJoining] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState(null);

  const challenge = challenges.find((c) => c.id === id);
  const board = useChallengeLeaderboard(id, Boolean(challenge?.joined));

  const showToast = (text, tone = "red") => {
    setToast({ text, tone });
    setTimeout(() => setToast(null), 2500);
  };

  // Drop `?submit=1` once it's been consumed so a refresh or back-navigation doesn't pop the
  // submit screen open again.
  useEffect(() => {
    if (openSubmit) router.replace(`/challenges/${id}`, { scroll: false });
  }, [openSubmit, id, router]);

  if (!challenge) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-lg font-bold text-foreground">Challenge not found</p>
        <button
          onClick={() => router.push("/")}
          className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white"
        >
          Back to Home
        </button>
      </div>
    );
  }

  const handleJoin = async () => {
    if (!user) return router.push("/login");
    setJoining(true);
    setJoinError(null);
    const result = await joinChallenge(challenge.id);
    setJoining(false);
    if (result.ok) showToast("Joined · +1 point");
    else setJoinError(result.error);
  };

  // Returns an error message for the modal to show, or nothing on success.
  const handleLeave = async () => {
    const result = await leaveChallenge(challenge.id);
    if (!result.ok) return result.error;
    setShowLeaveConfirm(false);
    showToast("You left this challenge", "neutral");
  };

  const handleSubmitResult = async (value, proof) => {
    const result = await submitResult(challenge.id, value, proof);
    if (!result.ok) return result.error;
    setShowModal(false);
    showToast(result.earned ? "Result submitted · +1 point" : "Result updated");
  };

  const canAct = challenge.open && !challenge.disqualified;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <button
          onClick={() => router.back()}
          aria-label="Back"
          className="text-foreground-secondary hover:text-foreground"
        >
          <BackIcon />
        </button>
        <h1 className="truncate text-base font-bold text-foreground">{challenge.title}</h1>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 pb-28">
        <div className="relative overflow-hidden border-b border-border-subtle bg-surface px-4 pb-5 pt-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rival-red to-orange-500" aria-hidden />
          <span className="inline-block rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">
            {challenge.category}
          </span>
          {challenge.postedDate && (
            <span className="ml-2 text-[11px] font-medium text-muted-2">Posted {challenge.postedDate}</span>
          )}
          <h2 className="mt-3 text-2xl font-extrabold text-foreground">{challenge.title}</h2>
          <p className="mt-1 text-sm font-semibold text-foreground-secondary">Goal: {challenge.goal}</p>

          <DetailSection title="The Workout">
            <p>{challenge.description}</p>
          </DetailSection>

          <DetailSection title="Rules">
            <ul className="list-disc space-y-1 pl-4">
              <li>
                Complete the workout between {challenge.startDate} and {challenge.endDate}.
              </li>
              <li>Results are ranked by {challenge.unit}. Submitting again replaces your previous result.</li>
              <li>Every result needs photo proof. Any member can flag a result that doesn&apos;t look right.</li>
              <li>
                Results found invalid are removed from the leaderboard, along with every point earned from this
                challenge, plus a 1-point penalty.
              </li>
            </ul>
          </DetailSection>

          <DetailSection title="Points">
            <ul className="space-y-1">
              <li className="flex justify-between">
                <span>Join</span>
                <span className="font-semibold text-foreground-secondary">+1</span>
              </li>
              <li className="flex justify-between">
                <span>Submit a photo-backed result (once)</span>
                <span className="font-semibold text-foreground-secondary">+1</span>
              </li>
              <li className="flex justify-between">
                <span>Finish 1st / 2nd / 3rd when it ends</span>
                <span className="font-semibold text-foreground-secondary">+15 / +10 / +5</span>
              </li>
            </ul>
            <p className="mt-1.5 text-xs text-muted-2">Leaving removes the points you earned from this challenge.</p>
          </DetailSection>

          <DetailSection title="How to Submit">
            <ol className="list-decimal space-y-1 pl-4">
              <li>Finish the workout and take a photo or screenshot that clearly shows your result.</li>
              <li>
                Tap <span className="font-semibold text-foreground-secondary">Submit Results</span> and enter your
                result in {challenge.unit}.
              </li>
              <li>Attach your photo. We check it against what you entered.</li>
            </ol>
          </DetailSection>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-rival-red/30 bg-rival-red/5 px-3 py-2.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-rival-red">Deadline</span>
            <span className="text-sm font-bold text-foreground">{challenge.endDate}</span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <InfoTile label="Duration" value={challenge.duration} />
            <InfoTile label="Prize" value={challenge.prize} />
            <InfoTile label="Start Date" value={challenge.startDate} />
            <InfoTile label="End Date" value={challenge.endDate} />
            <InfoTile label="Participants" value={challenge.participants.toLocaleString()} />
          </div>

          <div className="mt-4 rounded-xl border border-border-subtle bg-background p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">Requirements</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Submit a photo of your app, watch, or machine display showing your result — no submission is accepted without one.
              We automatically check the photo against what you enter: matches are confirmed right away, and
              anything that doesn&apos;t match (or can&apos;t be read) is flagged for manual review instead of rejected.
            </p>
          </div>

          {challenge.components && (
            <div className="mt-4 rounded-xl border border-border-subtle bg-background p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">By Discipline</p>
              <div className="mt-2 space-y-2.5">
                {challenge.components.map((c) => (
                  <div key={c.label}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-foreground-secondary">{c.label}</span>
                      <span className="font-semibold text-foreground">
                        {formatCompactDistance(c.current)}
                        {c.goal != null && <span className="text-muted-2">/{formatCompactDistance(c.goal)}</span>}
                        <span className="ml-1 text-[10px] font-normal text-muted-2">{c.unit}</span>
                      </span>
                    </div>
                    {c.goal != null && (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-raised">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rival-red to-orange-500"
                          style={{ width: `${Math.min(100, Math.round((c.current / c.goal) * 100))}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {challenge.joined && (
            <div
              className={`mt-4 rounded-xl border p-3 ${
                challenge.disqualified ? "border-rival-red/40 bg-rival-red/5" : "border-border-subtle bg-background"
              }`}
            >
              {challenge.disqualified ? (
                <p className="flex items-start gap-1.5 text-xs leading-relaxed text-foreground-secondary">
                  <AlertIcon size={13} className="mt-px text-rival-red" />
                  Your result was reviewed and marked invalid. It was removed from the leaderboard and you can&apos;t
                  submit again for this challenge.
                </p>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">Your result</p>
                    <p className="mt-0.5 text-sm font-bold text-foreground">
                      {challenge.myResult?.score != null
                        ? `${challenge.myResult.score.toLocaleString()} ${challenge.unit}`
                        : "Not submitted yet"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">Points earned</p>
                    <p className="mt-0.5 text-sm font-extrabold text-rival-red">{challenge.myResult?.pointsEarned ?? 0}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <section className="mt-5">
          <div className="flex items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-foreground">Leaderboard</h3>
              {challenge.joined && challenge.ended && (
                <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-bold text-muted">FINAL</span>
              )}
              {challenge.joined && !challenge.ended && (
                <span className="flex items-center gap-1 rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
                  <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-rival-red" />
                  LIVE
                </span>
              )}
            </div>
          </div>

          {!challenge.joined ? (
            <div className="mx-4 mt-3 flex flex-col items-center rounded-2xl border border-dashed border-border-subtle bg-surface px-6 py-8 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-raised text-muted-2">
                <LockIcon />
              </span>
              <p className="mt-3 text-sm font-semibold text-foreground">Join this challenge to see the leaderboard.</p>
              <p className="mt-1 text-xs text-muted-2">
                {challenge.participants.toLocaleString()} athletes are already competing.
              </p>
            </div>
          ) : board.loading ? (
            <p className="mx-4 mt-3 rounded-2xl border border-border-subtle bg-surface p-4 text-center text-sm text-muted-2">
              Loading leaderboard…
            </p>
          ) : board.error ? (
            <p className="mx-4 mt-3 rounded-2xl border border-border-subtle bg-surface p-4 text-center text-sm text-rival-red">
              {board.error}
            </p>
          ) : (
            <ul className="mx-4 mt-3 divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface">
              {board.entries.map((entry) => (
                <li
                  key={entry.id}
                  className={`flex items-center gap-3 px-4 py-3 ${entry.isSelf ? "bg-rival-red/5" : ""}`}
                >
                  <span
                    className={`w-5 shrink-0 text-sm font-extrabold ${
                      entry.rank === 1
                        ? "text-yellow-400"
                        : entry.rank === 2
                        ? "text-foreground-secondary"
                        : entry.rank === 3
                        ? "text-orange-400"
                        : "text-muted-2"
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-raised text-xs font-bold text-foreground">
                    {entry.initials}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-sm font-medium text-foreground">
                      {entry.name}
                      {entry.isSelf && <span className="text-[10px] font-bold text-rival-red">YOU</span>}
                      {entry.bonus > 0 && (
                        <span className="rounded-full bg-yellow-400/15 px-1.5 py-px text-[10px] font-bold text-yellow-500">
                          +{entry.bonus}
                        </span>
                      )}
                    </span>
                    {entry.proof && (
                      <span className="mt-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(entry.proof.photoUrl)}
                          className="overflow-hidden rounded-md border border-border-subtle"
                          aria-label="View proof photo"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                          <img src={entry.proof.photoUrl} alt="" loading="lazy" className="h-8 w-8 object-cover" />
                        </button>
                        <StatusPill verification={entry.proof.verification} />
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-right text-sm font-bold text-foreground">
                      {entry.score.toLocaleString()}
                      <span className="ml-1 text-[10px] font-normal text-muted-2">{challenge.unit}</span>
                    </span>
                    {/* No flagging your own result; flagging needs a signed-in account to dedupe on. */}
                    {!entry.isSelf && user?.email &&
                      (flaggedKeys.has(resultKey(challenge.id, entry.id)) ? (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-muted-3">
                          <FlagIcon size={10} /> Flagged
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setFlagTarget(entry)}
                          aria-label={`Flag ${entry.name}'s result`}
                          className="-mr-1.5 flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-muted-2 hover:bg-rival-red/10 hover:text-rival-red"
                        >
                          <FlagIcon size={10} /> Flag
                        </button>
                      ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {challenge.joined && canAct && (
          <div className="mt-8 flex justify-center px-4">
            <button
              onClick={() => setShowLeaveConfirm(true)}
              className="rounded-full px-4 py-2 text-xs font-semibold text-muted-2 underline-offset-4 hover:text-rival-red hover:underline"
            >
              Leave Challenge
            </button>
          </div>
        )}
      </main>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-bold shadow-lg ${
            toast.tone === "neutral" ? "bg-surface-raised text-foreground" : "bg-rival-red text-white"
          }`}
        >
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            {toast.text} {toast.tone !== "neutral" && <CheckIcon size={12} />}
          </span>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-md border-t border-border-subtle bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        {!loaded ? (
          <div className="h-11" />
        ) : challenge.disqualified ? (
          <p className="py-3 text-center text-xs font-semibold text-muted-2">Result removed after review</p>
        ) : challenge.ended ? (
          <p className="py-3 text-center text-xs font-semibold text-muted-2">
            This challenge ended {challenge.endDate}
            {challenge.myResult?.placement ? ` · You placed #${challenge.myResult.placement}` : ""}
          </p>
        ) : challenge.joined ? (
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 rounded-full border border-rival-red px-3 py-3 text-xs font-bold text-rival-red">
              <CheckIcon size={12} /> Joined
            </span>
            <button
              onClick={() => setShowModal(true)}
              className="flex-1 rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white hover:bg-red-600"
            >
              SUBMIT RESULTS
            </button>
          </div>
        ) : (
          <>
            {joinError && <p className="mb-2 text-center text-xs text-rival-red">{joinError}</p>}
            <button
              onClick={handleJoin}
              disabled={joining || !challenge.open}
              className="w-full rounded-full bg-rival-red py-3 text-sm font-extrabold tracking-wide text-white hover:bg-red-600 disabled:opacity-60"
            >
              {!user ? "SIGN IN TO JOIN" : joining ? "JOINING…" : challenge.open ? "JOIN CHALLENGE" : "NOT OPEN YET"}
            </button>
          </>
        )}
      </div>

      {showModal && challenge.joined && canAct && (
        <SubmitResultModal
          challenge={challenge}
          onClose={() => setShowModal(false)}
          onSubmit={handleSubmitResult}
        />
      )}

      {flagTarget && (
        <FlagResultModal
          challenge={challenge}
          entry={flagTarget}
          user={user}
          onClose={() => setFlagTarget(null)}
          onFlagged={() => markFlagged(resultKey(challenge.id, flagTarget.id))}
        />
      )}

      {showLeaveConfirm && (
        <LeaveChallengeModal
          pointsEarned={challenge.myResult?.pointsEarned ?? 0}
          onCancel={() => setShowLeaveConfirm(false)}
          onLeave={handleLeave}
        />
      )}

      {lightboxUrl && <PhotoLightbox photoUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
    </div>
  );
}
