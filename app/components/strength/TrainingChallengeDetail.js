"use client";

import FormatPicker from "@/app/components/FormatPicker";
import MovementStandard from "@/app/components/strength/MovementStandard";
import EquipmentStandard, { hasEquipmentStandard } from "@/app/components/strength/EquipmentStandard";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import CategoryIcon, { AlertIcon, CheckIcon } from "@/app/components/CategoryIcon";
import PhotoLightbox from "@/app/components/PhotoLightbox";
import GuideVideo from "@/app/components/GuideVideo";
import { guideVideoFor } from "@/app/lib/guideVideos";
import { ChallengeStartLine, CompletionBanner } from "@/app/components/KairosChallengeLines";
import { MAX_PHOTO_BYTES, readPhoto } from "@/app/lib/readPhoto";
import { endsInLabel } from "@/app/lib/challengeDates";
import { challengeToday, formatRunDay } from "@/app/lib/runningGoals";
import { formatLogValue, logPrompt, logUnitWord } from "@/app/lib/strengthChallenges";
import { parseLevel, safetyConfig } from "@/app/lib/safetyPrep";
import StepTestTimer from "@/app/components/safety/StepTestTimer";
import { customRules } from "@/app/lib/customChallenges";
import { useStrengthPlan } from "@/app/lib/strengthClient";
import JoinWelcomeSheet from "@/app/components/JoinWelcomeSheet";
import { ProofCodeCard, ProofKindPicker, codeReady, photoMedia, useProofCode } from "@/app/components/ProofCode";

// The detail page for a Strength training challenge (app/lib/strengthChallenges.js): personal, no
// points and no leaderboard. Members follow the plan, log their number with a photo, and earn a
// completion badge when they reach the target.

export const PERSONAL_LABEL = "Personal challenge — for accountability, not competition.";

export function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
    </svg>
  );
}

export function Section({ title, children }) {
  return (
    <section>
      <h3 className="text-heading text-foreground">{title}</h3>
      <div className="mt-3 text-body text-muted">{children}</div>
    </section>
  );
}

export function Fact({ label, value, sub, accent = false }) {
  return (
    <div className={`rounded-2xl border p-4 ${accent ? "border-rival-red/30 bg-rival-red/5" : "border-border-subtle bg-surface"}`}>
      <dt className={`text-label uppercase ${accent ? "text-rival-red" : "text-muted-2"}`}>{label}</dt>
      <dd className="mt-1.5 text-subheading text-foreground">{value}</dd>
      {sub && <dd className="mt-0.5 text-meta text-muted">{sub}</dd>}
    </div>
  );
}

export function PersonalChallengeLabel({ className = "" }) {
  return (
    <p className={`flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-meta font-semibold text-sky-300 ${className}`}>
      <span aria-hidden>🎯</span>
      {PERSONAL_LABEL}
    </p>
  );
}

// The plan: sets / reps / rest per step, plus notes. Editable at /admin/strength.
export function PlanTable({ plan, loading }) {
  if (loading) return <p className="text-meta text-muted-2">Loading plan…</p>;
  if (!plan.steps.length && !plan.notes) return <p className="text-meta text-muted-2">No plan yet.</p>;
  return (
    <>
      {plan.steps.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
          <table className="w-full text-left text-meta">
            <thead className="bg-surface-raised text-label uppercase text-muted-2">
              <tr>
                <th className="px-3 py-2 font-semibold">Exercise</th>
                <th className="px-2 py-2 font-semibold">Sets</th>
                <th className="px-2 py-2 font-semibold">Reps</th>
                <th className="px-3 py-2 font-semibold">Rest</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {plan.steps.map((step, i) => (
                <tr key={i}>
                  <td className="px-3 py-2.5 font-semibold text-foreground">{step.name}</td>
                  <td className="px-2 py-2.5 text-foreground-secondary">{step.sets || "—"}</td>
                  <td className="px-2 py-2.5 text-foreground-secondary">{step.reps || "—"}</td>
                  <td className="px-3 py-2.5 text-foreground-secondary">{step.rest || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {plan.notes && <p className="mt-3">{plan.notes}</p>}
    </>
  );
}

// "12:34" / "1:02:03" / "754" -> seconds, or null.
function parseTime(text) {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  const seconds = nums.reduce((total, n) => total * 60 + n, 0);
  if (nums.length > 1 && nums.slice(1).some((n) => n >= 60)) return null;
  return seconds > 0 ? seconds : null;
}

function LogModal({ challenge, onClose, onSave }) {
  const timed = challenge.log === "time";
  // Beep test: "9.4" = level 9, shuttle 4 (stored as 904).
  const level = challenge.log === "level";
  const lastDay = [challenge.endDay, challengeToday()].sort()[0];
  const [value, setValue] = useState("");
  const [date, setDate] = useState(lastDay);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoError, setPhotoError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Custom challenges (Admin > Challenges): decimals for miles, and maybe no photo.
  // Personal tests (testCatalog.js): the photo is optional, and with one there are no code or
  // screenshot rules (nothing is ranked).
  const optionalPhoto = Boolean(challenge.photoOptional);
  const noProof = Boolean(challenge.custom && challenge.proofType === "none") || optionalPhoto;
  // Anti-cheating checks (app/lib/challengeProof.js): the one-time code for a display photo, the
  // log's day as an app screenshot's activity date, and the photo's duplicate-check fingerprints.
  const proofCode = useProofCode(challenge.id, !noProof);
  const [proofKind, setProofKind] = useState(null);
  const [media, setMedia] = useState(null);
  const decimals = challenge.logDecimals || 0;
  const numberPattern = decimals ? /^\d+(\.\d{1,2})?$/ : /^\d+$/;
  const parsed = timed ? parseTime(value) : level ? parseLevel(value) : numberPattern.test(value.trim()) ? Number(value) : null;
  const canSave =
    parsed != null &&
    parsed > 0 &&
    (!challenge.maxLogValue || parsed <= challenge.maxLogValue) &&
    (noProof ||
      (Boolean(photoUrl) && Boolean(media) && (proofKind === "screenshot" || (proofKind === "display" && codeReady(proofCode, true))))) &&
    date >= challenge.startDay &&
    date <= lastDay;

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return setPhotoError("Choose an image file.");
    if (file.size > MAX_PHOTO_BYTES) return setPhotoError("Image is too large (max 15MB).");
    setPhotoError(null);
    setMedia(null);
    readPhoto(file)
      .then((url) => {
        setPhotoUrl(url);
        return photoMedia(file, url).then(setMedia);
      })
      .catch(() => setPhotoError("Couldn't read that image. Try another one."));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const message = await onSave(
      noProof
        ? { value: parsed, date, photoUrl: null }
        : optionalPhoto
          ? { value: parsed, date, photoUrl: photoUrl || null }
          : {
            value: parsed,
            date,
            photoUrl,
            proofKind,
            ...(proofKind === "display" ? { proofCode: proofCode.code } : {}),
            media: { photoFileHash: media?.photoFileHash, photoDHash: media?.photoDHash },
          }
    );
    if (message) {
      setError(message);
      setSaving(false);
    }
  };

  const inputClass =
    "mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center">
      <form onSubmit={submit} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Log Progress</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            <CloseIcon />
          </button>
        </div>
        <p className="-mt-3 text-xs text-muted-2">{challenge.title}</p>

        <div>
          <label className="text-xs font-medium text-muted" htmlFor="log-value">
            {logPrompt(challenge)}
          </label>
          <input
            id="log-value"
            autoFocus
            inputMode={timed ? "text" : decimals || level ? "decimal" : "numeric"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={timed || level ? (challenge.timePlaceholder || "mm:ss, e.g. 6:45") : "e.g. 50"}
            className={inputClass}
          />
        </div>

        <div>
          <label className="text-xs font-medium text-muted" htmlFor="log-date">
            {proofKind === "screenshot" ? "Activity date (as shown in the screenshot)" : "Day you did it"}
          </label>
          <input
            id="log-date"
            type="date"
            required
            min={challenge.startDay}
            max={lastDay}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
          />
        </div>

        {!noProof && <ProofKindPicker value={proofKind} onChange={setProofKind} />}
        {!noProof && proofKind && <ProofCodeCard proofCode={proofCode} use={proofKind} />}

        {(!noProof || optionalPhoto) && (
        <div>
          <p className="text-xs font-medium text-muted">
            Photo <span className="text-muted-3">{optionalPhoto ? "(optional)" : "(required)"}</span>
          </p>
          <p className="mt-0.5 text-meta text-muted-2">
            {timed ? "A screenshot of your timer showing your finishing time." : "A photo of your counter or timer, or a quick selfie after the set."}{" "}
            Photos used before (by anyone) are flagged for review.
          </p>
          <input type="file" accept="image/*" id="log-photo" className="hidden" onChange={handleFile} />
          <label
            htmlFor="log-photo"
            className={`mt-2 block cursor-pointer overflow-hidden rounded-xl border ${
              photoUrl ? "border-border-subtle" : "flex h-20 items-center justify-center border-dashed border-border-subtle bg-background text-label uppercase text-muted-2"
            }`}
          >
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- runtime data URL, not a static asset
              <img src={photoUrl} alt="Photo preview" className="h-36 w-full object-cover" />
            ) : (
              "Add photo"
            )}
          </label>
          {photoError && <p className="mt-1 text-xs text-rival-red">{photoError}</p>}
        </div>
        )}

        {error && <p className="text-center text-xs text-rival-red">{error}</p>}
        <button type="submit" disabled={!canSave || saving} className="btn btn-primary w-full">
          {saving ? "Saving…" : "Save"}
        </button>
      </form>
    </div>
  );
}

export function LeaveModal({ onCancel, onLeave }) {
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState(null);
  const leave = async () => {
    setLeaving(true);
    const message = await onLeave();
    if (message) {
      setError(message);
      setLeaving(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-bold text-foreground">Leave challenge?</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted">Everything you&apos;ve logged for this challenge will be removed.</p>
        {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
        <div className="mt-5 flex gap-2">
          <button autoFocus onClick={onCancel} className="btn btn-secondary flex-1">
            Cancel
          </button>
          <button onClick={leave} disabled={leaving} className="btn btn-primary flex-1">
            {leaving ? "Leaving…" : "Leave"}
          </button>
        </div>
      </div>
    </div>
  );
}

// `preview`: shown in Admin > Challenges as members will see it, with every action off.
export default function TrainingChallengeDetail({ challenge, openLog = false, preview = false }) {
  const router = useRouter();
  const { user } = useAuth();
  const { loaded, leaveChallenge, logTraining, deleteTrainingLog } = useChallenges();
  const { plan, loading: planLoading } = useStrengthPlan(challenge);
  const [showLog, setShowLog] = useState(openLog);
  const [showLeave, setShowLeave] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [toast, setToast] = useState(null);
  const [showJoin, setShowJoin] = useState(false);

  const showToast = (text) => {
    setToast(text);
    setTimeout(() => setToast(null), 2500);
  };

  const progress = challenge.trainingProgress;
  const logs = challenge.myResult?.logs || [];
  const target = challenge.target;

  // Join opens the join screen (JoinWelcomeSheet); "I agree, let's go" there is what joins.
  const handleJoin = () => {
    if (preview) return;
    if (!user) return router.push("/login");
    setShowJoin(true);
  };

  const handleSave = async (entry) => {
    const result = await logTraining(challenge.id, entry);
    if (!result.ok) return result.error;
    setShowLog(false);
    showToast(result.completed ? "Challenge complete · badge earned 🏅" : "Logged");
  };

  const handleDelete = async (log) => {
    if (!window.confirm(`Delete this log (${formatLogValue(challenge, log.value)})?`)) return;
    const result = await deleteTrainingLog(challenge.id, log.id);
    showToast(result.ok ? "Log deleted" : result.error);
  };

  const handleLeave = async () => {
    const result = await leaveChallenge(challenge.id);
    if (!result.ok) return result.error;
    setShowLeave(false);
    showToast("You left this challenge");
  };

  const custom = Boolean(challenge.custom);
  const unitWord = logUnitWord(challenge);
  const noProof = custom && challenge.proofType === "none";
  const personalTest = target?.kind === "best";
  const howTo = personalTest
    ? challenge.howTo || [
        "Warm up, then do the test.",
        `Tap Log Progress and type your result${challenge.log === "time" ? " (mm:ss)" : ""}. A photo is optional.`,
        "Your best log counts. Log again any time this month to beat it.",
      ]
    : custom
    ? [
        `Log each session's ${unitWord}${noProof ? "" : " with a photo"}. Several logs on the same day add up.`,
        `Your logs add up toward ${challenge.goal}.`,
        `Reach it by ${challenge.endDate} to complete it and earn the badge.`,
      ]
    : target.kind === "once"
      ? [
          "Warm up, then follow the plan below.",
          challenge.log === "time" ? "Time yourself from the first rep to the last." : "Do the set and count your reps.",
          "Tap Log Progress, enter your number and attach a photo (a timer screenshot works). Logging it completes the challenge.",
        ]
      : target.kind === "daily"
        ? [
            `Do at least ${target.perDay} push-ups every day.`,
            "Log them each day with a photo. Several logs on the same day add up.",
            `Hit ${target.perDay} on ${target.days} days in a row to complete it. Miss a day and the streak starts again.`,
          ]
        : [
            "Do push-ups whenever you like and log each session with a photo.",
            `Your logs add up toward ${target.total.toLocaleString()}.`,
            `Reach ${target.total.toLocaleString()} by ${challenge.endDate} to complete it.`,
          ];

  return (
    <div className={`flex flex-col bg-background ${preview ? "" : "min-h-screen"}`}>
      <header
        className={`${preview ? "hidden" : "sticky top-0 z-30 flex"} items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur`}
      >
        <button onClick={() => router.back()} aria-label="Back" className="text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="truncate text-base font-bold text-foreground">{challenge.title}</h1>
      </header>

      <main className={`mx-auto w-full max-w-md flex-1 ${preview ? "pb-4" : "pb-32"}`}>
        {challenge.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image in the challenge-images bucket
          <img src={challenge.imageUrl} alt="" className="aspect-[1200/630] w-full object-cover" />
        )}
        <div className="px-4 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rival-red/10 px-3 py-1 text-meta font-semibold text-rival-red">
              <CategoryIcon category={challenge.category} size={15} />
              {challenge.category}
            </span>
            <span className="rounded-full bg-surface-raised px-3 py-1 text-meta font-semibold text-foreground-secondary">Training</span>
          </div>
          <h2 className="mt-4 text-display text-foreground">{challenge.title}</h2>
          <FormatPicker challenge={challenge} />
          <p className="mt-2 text-body text-muted">{challenge.summary}</p>
          <PersonalChallengeLabel className="mt-4" />
          {challenge.paused && (
            <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-meta font-semibold text-amber-400">
              This challenge is paused. Joining and logging are on hold for now.
            </p>
          )}

          {challenge.joined && (
            <div className="mt-6 rounded-2xl border border-border-subtle bg-surface p-4">
              <p className="text-label uppercase text-muted-2">Your progress</p>
              <p className="mt-1 text-subheading text-foreground">{progress.label}</p>
              <div
                className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface-raised"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress.percent}
                aria-label="Progress toward the target"
              >
                <div
                  className={`h-full rounded-full transition-all ${challenge.completed ? "bg-emerald-500" : "bg-rival-red"}`}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              {challenge.completed && <CompletionBanner detail="Completed: badge earned" />}
              {logs.length > 0 && (
                <ul className="mt-4 divide-y divide-border-subtle border-t border-border-subtle">
                  {logs.map((log) => (
                    <li key={log.id} className="flex items-center gap-3 py-2.5">
                      {log.photoUrl && (
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(log.photoUrl)}
                        className="shrink-0 overflow-hidden rounded-md border border-border-subtle"
                        aria-label="View photo"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                        <img src={log.photoUrl} alt="" loading="lazy" className="h-9 w-9 object-cover" />
                      </button>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold text-foreground">{formatLogValue(challenge, log.value)}</span>
                        <span className="block text-meta text-muted-2">{formatRunDay(log.date)}</span>
                      </span>
                      {challenge.open && (
                        <button
                          type="button"
                          onClick={() => handleDelete(log)}
                          className="min-h-8 rounded-full px-2 text-label text-muted-2 hover:bg-rival-red/10 hover:text-rival-red"
                        >
                          Delete
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <dl className="mt-6 grid grid-cols-2 gap-3">
            <Fact label="Dates" value={`${challenge.startDate.replace(/, \d{4}$/, "")} – ${challenge.endDate}`} sub={endsInLabel(challenge)} accent />
            <Fact label="Goal" value={challenge.goal} />
            <Fact label="Reward" value="Completion badge" sub="No points or leaderboard" />
            <Fact label="Joined" value={challenge.participants.toLocaleString()} />
          </dl>
        </div>

        <div className="mt-10 space-y-10 px-4">
          <GuideVideo url={guideVideoFor(challenge)} />
          {custom || challenge.target?.kind === "best" ? (
            <Section title="The Challenge">
              <p>{challenge.description}</p>
            </Section>
          ) : (
            <Section title="The Plan">
              <PlanTable plan={plan} loading={planLoading} />
            </Section>
          )}

          <Section title="How It Works">
            <ol className="space-y-4">
              {howTo.map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rival-red/10 text-meta font-bold text-rival-red">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Section>

          {personalTest && challenge.settingsKey && (
            <Section title="Movement Standard">
              <MovementStandard challenge={challenge} />
            </Section>
          )}
          {personalTest && hasEquipmentStandard(challenge) && (
            <Section title="Equipment">
              <EquipmentStandard challenge={challenge} />
            </Section>
          )}
          {personalTest && challenge.target.milestones?.length > 0 && (
            <Section title="Badges">
              <ul className="flex flex-wrap gap-2" data-testid="milestone-badges">
                {challenge.target.milestones.map((m) => {
                  const earned = progress?.milestones?.includes(m);
                  return (
                    <li
                      key={m}
                      className={`rounded-full px-3 py-1 text-meta font-semibold ${earned ? "bg-rival-red text-white" : "bg-surface-raised text-muted-2"}`}
                    >
                      {earned ? "🏅 " : ""}
                      {formatLogValue(challenge, m)}
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}
          {challenge.stepTimer && (
            <Section title="Step Test Timer">
              <StepTestTimer
                seconds={challenge.stepTimer.seconds}
                cadence={safetyConfig().stepTest.cadence}
                stepHeight={safetyConfig().stepTest.stepHeight}
                instructions={safetyConfig().stepTest.instructions}
                demoVideoUrl={safetyConfig().stepTest.demoVideoUrl}
              />
            </Section>
          )}
          {challenge.safetyNote && (
            <Section title="Safety">
              <p className="rounded-2xl border border-border-subtle bg-surface px-4 py-3 text-foreground-secondary">{challenge.safetyNote}</p>
            </Section>
          )}

          {challenge.standard?.length > 0 && (
            <Section title="Push-Up Standard">
              <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
                {challenge.standard.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="How to earn points">
            <p className="rounded-2xl border border-border-subtle bg-surface px-4 py-3 text-foreground-secondary">
              Personal challenge — earn a badge, no points.
            </p>
          </Section>

          <Section title="Rules">
            <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
              {custom ? (
                customRules(challenge).map((rule) => <li key={rule}>{rule}</li>)
              ) : (
              <>
              <li>
                Runs {challenge.startDate} to {challenge.endDate}, Central time. Join any time before it ends; log any day in
                that window, up to today.
              </li>
              <li>{challenge.photoOptional ? "Type your result. A photo is optional." : "Every log needs a photo."}</li>
              <li>This is a personal challenge: there are no points and no leaderboard. Only you see your logs.</li>
              {personalTest && challenge.personalReason && <li>{challenge.personalReason}</li>}
              </>
              )}
              {!(custom && challenge.proofType === "none") && !challenge.photoOptional && (
                <>
                  <li>
                    Tap Log to get a one-time code (valid 30 minutes). A display photo must show the code in the same photo; an app
                    screenshot needs no code, but its date is the day you log.
                  </li>
                  <li>Photos used before (by anyone, in any challenge) are flagged for review.</li>
                </>
              )}
            </ul>
          </Section>
        </div>

        {challenge.joined && !challenge.ended && (
          <div className="mt-10 flex justify-center px-4">
            <button
              onClick={() => setShowLeave(true)}
              className="min-h-11 rounded-full px-4 text-meta font-semibold text-muted-2 underline-offset-4 hover:text-rival-red hover:underline"
            >
              Leave Challenge
            </button>
          </div>
        )}
        {!preview && <ChallengeStartLine challenge={challenge} />}
      </main>

      {toast && (
        <div role="status" className="fixed bottom-28 left-1/2 z-40 -translate-x-1/2 rounded-full bg-rival-red px-5 py-2.5 text-meta font-semibold text-white shadow-lg">
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            {toast} <CheckIcon size={12} />
          </span>
        </div>
      )}

      <div
        className={`${preview ? "sticky" : "fixed inset-x-0"} bottom-0 z-30 mx-auto w-full max-w-md border-t border-border-subtle bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur`}
      >
        {preview ? (
          <button type="button" disabled className="btn btn-primary w-full">
            {challenge.upcoming ? `Join · Starts ${challenge.startLabel}` : "Join Challenge"}
          </button>
        ) : !loaded ? (
          <div className="h-12" />
        ) : challenge.ended ? (
          <p className="py-3 text-center text-meta font-medium text-muted-2">
            This challenge ended {challenge.endDate}
            {challenge.completed ? " · Completed 🏅" : ""}
          </p>
        ) : challenge.joined ? (
          <div className="flex items-center gap-3">
            <span className="btn btn-accent-outline pointer-events-none px-4">
              <CheckIcon size={16} /> Joined
            </span>
            {challenge.upcoming ? (
              <span className="btn btn-secondary pointer-events-none flex-1 text-muted">Starts {challenge.startLabel}</span>
            ) : (
              <button onClick={() => setShowLog(true)} disabled={!challenge.open || challenge.paused} className="btn btn-primary flex-1">
                Log Progress
              </button>
            )}
          </div>
        ) : (
          <>
            <button onClick={handleJoin} disabled={!challenge.joinable || challenge.paused} className="btn btn-primary w-full">
              {!user
                ? "Sign In to Join"
                : challenge.paused
                  ? "Paused"
                : !challenge.joinable
                    ? "Joining Closed"
                    : challenge.upcoming
                      ? `Join · Starts ${challenge.startLabel}`
                      : "Join Challenge"}
            </button>
          </>
        )}
      </div>

      {showLog && challenge.joined && challenge.open && !challenge.paused && !preview && (
        <LogModal challenge={challenge} onClose={() => setShowLog(false)} onSave={handleSave} />
      )}
      {showJoin && !challenge.joined && (
        <JoinWelcomeSheet
          challenge={challenge}
          onClose={() => setShowJoin(false)}
          onJoined={() => {
            setShowJoin(false);
            showToast("Joined");
          }}
        />
      )}
      {showLeave && <LeaveModal onCancel={() => setShowLeave(false)} onLeave={handleLeave} />}
      {lightboxUrl && <PhotoLightbox photoUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
    </div>
  );
}
