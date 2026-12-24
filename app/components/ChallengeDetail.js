"use client";

import FormatPicker from "@/app/components/FormatPicker";
import AdminPreviewBadge from "@/app/components/AdminPreviewBadge";
import { memberHiddenReason } from "@/app/lib/challengeLayout";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useChallenges, useChallengeLeaderboard } from "@/app/lib/ChallengesContext";
import { analyzePhoto, valuesMatch } from "@/app/lib/photoVerification";
import { formatCompactDistance } from "@/app/lib/formatDistance";
import GuideVideo from "@/app/components/GuideVideo";
import { guideVideoFor } from "@/app/lib/guideVideos";
import CategoryIcon, { CheckIcon, AlertIcon, FlagIcon } from "@/app/components/CategoryIcon";
import { endsInLabel, isDayInChallenge } from "@/app/lib/challengeDates";
import { ProofCodeCard, ProofKindPicker, codeReady, photoMedia, useProofCode } from "@/app/components/ProofCode";
import { useAuth } from "@/app/lib/AuthContext";
import { submitFlag, useMyFlags } from "@/app/lib/challengeFlags";
import { FLAG_REASONS, resultKey } from "@/app/lib/challengeFlagReasons";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { MAX_PHOTO_BYTES as MAX_BYTES, readPhoto } from "@/app/lib/readPhoto";
import { FINISH_POINTS, PLACEMENT_BONUS } from "@/app/lib/challengePoints";
import JoinWelcomeSheet from "@/app/components/JoinWelcomeSheet";
import { DisputeModal, DisputePanel } from "@/app/components/disputes/DisputeParts";
import { useChallengeDisputes } from "@/app/lib/disputesClient";
import { DISPUTE_WINDOW_HOURS } from "@/app/lib/challengeDisputes";
import PhotoLightbox from "@/app/components/PhotoLightbox";
import { ChallengeStartLine, CompletionBanner } from "@/app/components/KairosChallengeLines";
import TrainingChallengeDetail from "@/app/components/strength/TrainingChallengeDetail";
import HundredDaysDetail from "@/app/components/strength/HundredDaysDetail";
import LiftLogDetail from "@/app/components/strength/LiftLogDetail";
import CompetitiveSubmitModal, { VideoLightbox, VideoRules } from "@/app/components/strength/CompetitiveSubmitModal";
import { isCompetitiveStrength, isTrainingChallenge } from "@/app/lib/strengthChallenges";
import HyroxSubmitModal from "@/app/components/strength/HyroxSubmitModal";
import MovementStandard from "@/app/components/strength/MovementStandard";
import EquipmentStandard, { hasEquipmentStandard } from "@/app/components/strength/EquipmentStandard";
import { competitionDivisionLabel, divisionNoun } from "@/app/lib/competitionDivisions";
import DownloadVideoButton from "@/app/components/strength/DownloadVideoButton";
import { isDekaTest } from "@/app/lib/dekaTests";
import { ATTEMPTS_RULE } from "@/app/lib/challengeAttempts";
import { retentionRule } from "@/app/lib/videoRetention";
import { SETUP_TIPS, isHyroxTest } from "@/app/lib/hyroxTests";
import { AGE_GROUPS, DIVISION_AWARDS, DIVISIONS, ageGroupLabel, divisionLabel } from "@/app/lib/leaderboardDivisions";
import { customHowTo, customRules, formatChallengeScore, parseTime } from "@/app/lib/customChallenges";
import {
  approxDistance,
  formatAmount,
  formatGoalProgress,
  goalSport,
  goalWords,
  challengeToday,
  formatRunDay,
  groupRunsByDay,
  isRunningGoalJoinClosed,
} from "@/app/lib/runningGoals";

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

function Fact({ label, value, sub, accent = false }) {
  return (
    <div className={`rounded-2xl border p-4 ${accent ? "border-rival-red/30 bg-rival-red/5" : "border-border-subtle bg-surface"}`}>
      <dt className={`text-label uppercase ${accent ? "text-rival-red" : "text-muted-2"}`}>{label}</dt>
      <dd className="mt-1.5 text-subheading text-foreground">{value}</dd>
      {sub && <dd className="mt-0.5 text-meta text-muted">{sub}</dd>}
    </div>
  );
}

function DetailSection({ title, children }) {
  return (
    <section>
      <h3 className="text-heading text-foreground">{title}</h3>
      <div className="mt-3 text-body text-muted">{children}</div>
    </section>
  );
}

// Gold, silver and bronze medal for the placement rows of "How to earn points".
const MEDAL_COLORS = {
  1: { ribbon: "#B45309", face: "#FBBF24", rim: "#D97706" },
  2: { ribbon: "#64748B", face: "#E2E8F0", rim: "#94A3B8" },
  3: { ribbon: "#7C2D12", face: "#D97706", rim: "#9A3412" },
};

function MedalIcon({ place, size = 20 }) {
  const c = MEDAL_COLORS[place];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 2h4l2 6h-4z M13 2h4l-2 6h-4z" fill={c.ribbon} />
      <circle cx="12" cy="15" r="7" fill={c.face} stroke={c.rim} strokeWidth="1.5" />
      <text x="12" y="18.5" textAnchor="middle" fontSize="9" fontWeight="700" fill={c.ribbon}>
        {place}
      </text>
    </svg>
  );
}

// "How to earn points": one row per reward, then the conditions in plain lines. Amounts come from
// the same table the server pays from (challengePoints.js), so the page can't drift from what
// members actually earn.
function PointsGuide({ challenge, runningGoal, competitive }) {
  // Custom challenges (Admin > Challenges) can have points or places turned off.
  if (challenge.custom && !challenge.pointsEnabled) {
    return <p>This one is for the completion badge only. It doesn&apos;t earn points.</p>;
  }
  const places = !challenge.custom || challenge.placementsEnabled;
  const disputesOn = !challenge.custom || challenge.disputesEnabled;
  const reviewed = competitive && (!challenge.custom || challenge.reviewTop3);
  const rows = [
    {
      label: runningGoal
        ? `Finish the challenge: reach the goal (${formatAmount(challenge.sport, challenge.goalAmount)})`
        : isHyroxTest(challenge)
          ? "Finish the challenge: submit your result, photo and video"
          : competitive
          ? "Finish the challenge: submit your video"
          : "Finish the challenge",
      points: FINISH_POINTS,
    },
    ...(places ? [1, 2, 3] : []).map((place) => ({
      label: `${["1st", "2nd", "3rd"][place - 1]} place${challenge.awardsByCompetitionDivision ? ` in your ${divisionNoun(challenge)}` : DIVISION_AWARDS ? " (in your division)" : " overall"}`,
      points: PLACEMENT_BONUS[place],
      place,
    })),
  ];
  // Joined before the finish rule: their join / first-result points were paid straight away.
  const legacy = challenge.joined && challenge.myResult && !challenge.myResult.pointsModel;
  return (
    <>
      <ul className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center gap-3 px-4 py-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center">
              {row.place ? <MedalIcon place={row.place} /> : <CheckIcon size={16} className="text-rival-red" />}
            </span>
            <span className="min-w-0 flex-1 text-foreground-secondary">{row.label}</span>
            <span className="shrink-0 font-semibold text-foreground">{row.points} pts</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1 text-meta text-muted-2">
        <p>
          You must finish the challenge to earn any points.{places ? " Places are awarded when the challenge ends." : ""}
        </p>
        {places && disputesOn && (
          <p>
            Place points are paid {DISPUTE_WINDOW_HOURS} hours after it ends, once any disputes are settled. In that time,
            members who finished can dispute a result.
          </p>
        )}
        {reviewed && places && (
          <p>
            The top 3 videos{topThreeScope(challenge, true)} are reviewed before places are paid.
          </p>
        )}
        {legacy && <p>You joined before this rule, so the points you already earned here stay yours.</p>}
      </div>
    </>
  );
}

// The member's own points status, e.g. "2 pts pending — 12.4 / 30 mi to go".
function pointsStatus(challenge) {
  const mine = challenge.myResult;
  if (!mine || mine.disqualified) return null;
  const earned = mine.pointsEarned ?? 0;
  const pts = (n) => `${n} ${n === 1 ? "pt" : "pts"}`;
  if (!mine.pointsModel) return earned > 0 ? `${pts(earned)} earned` : null;
  if (mine.pendingPoints > 0) {
    if (challenge.kind === "running-goal") {
      return `${pts(mine.pendingPoints)} pending — ${formatGoalProgress(challenge.sport, mine.score, challenge.goalAmount)} to go`;
    }
    if (isHyroxTest(challenge)) return `${pts(mine.pendingPoints)} pending — submit your result, photo and video`;
    if (isCompetitiveStrength(challenge)) return `${pts(mine.pendingPoints)} pending — submit your video`;
    return `${pts(mine.pendingPoints)} pending — submit your result`;
  }
  if (mine.finished) return `${pts(earned)} earned — challenge finished`;
  if (challenge.ended) return "No points — the challenge ended before you finished";
  return null;
}

function PointsStatusLine({ challenge }) {
  const text = pointsStatus(challenge);
  if (!text) return null;
  const pending = challenge.myResult?.pendingPoints > 0;
  return (
    <p
      className={`mt-3 rounded-xl px-3 py-2 text-meta font-semibold ${
        pending ? "bg-amber-500/10 text-amber-400" : "bg-surface-raised text-foreground-secondary"
      }`}
    >
      {text}
    </p>
  );
}

// "Points" figure on the member's box: earned, with pending ones underneath.
function PointsStat({ challenge }) {
  const pending = challenge.myResult?.pendingPoints ?? 0;
  return (
    <div className="text-right">
      <p className="text-label uppercase text-muted-2">Points</p>
      <p className="mt-1 text-subheading text-rival-red">{challenge.myResult?.pointsEarned ?? 0}</p>
      {pending > 0 && <p className="text-label text-amber-400">+{pending} pending</p>}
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

// Also the "Log a Run" screen for running mileage goals (one run's miles + its photo).
// `countsToward(date)` lists the member's running challenges a run on that day counts toward.
function SubmitResultModal({ challenge, onClose, onSubmit, countsToward }) {
  const runMode = challenge.kind === "running-goal";
  // Custom challenges: no proof needed, or a time ("12:34") instead of a number.
  const noProof = Boolean(challenge.custom && challenge.proofType === "none");
  const timeMode = challenge.scoreFormat === "time";
  const sport = runMode ? goalSport(challenge) : null;
  const words = runMode ? goalWords(challenge.sport) : null;
  // Goal challenges: the day of the run, any day of the challenge up to today (Central), including
  // days before the member joined.
  const lastRunDay = runMode ? [challenge.endDay, challengeToday()].sort()[0] : null;
  const [runDate, setRunDate] = useState(lastRunDay);
  const [step, setStep] = useState("form"); // "form" | "analyzing" | "result"
  const [value, setValue] = useState("");
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoError, setPhotoError] = useState(null);
  const [analysis, setAnalysis] = useState(null); // { detectedValue, verification }
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  // Anti-cheating checks (app/lib/challengeProof.js): Display photo (code in the photo) or App
  // screenshot (activity date inside the challenge), plus the photo's duplicate-check fingerprints.
  const proofCode = useProofCode(challenge.id, !noProof);
  const [proofKind, setProofKind] = useState(null);
  const [activityDate, setActivityDate] = useState("");
  const [media, setMedia] = useState(null);
  const today = challengeToday();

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
    setMedia(null);
    readPhoto(file)
      .then((url) => {
        setPhotoUrl(url);
        return photoMedia(file, url).then(setMedia);
      })
      .catch(() => setPhotoError("Couldn't read that image. Try another one."));
  };

  const parsed = timeMode ? (parseTime(value) ?? NaN) : parseFloat(value);
  const canSubmit =
    value.trim().length > 0 &&
    !Number.isNaN(parsed) &&
    (!timeMode || parsed > 0) &&
    (noProof ||
      (Boolean(photoUrl) &&
        Boolean(media) &&
        (proofKind === "display"
          ? codeReady(proofCode, true)
          : proofKind === "screenshot" && (runMode || isDayInChallenge(challenge, activityDate))))) &&
    (!runMode ||
      (parsed > 0 && parsed <= sport.maxPerLog && Boolean(runDate) && runDate >= challenge.startDay && runDate <= lastRunDay));

  const runAnalysis = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (noProof) {
      setSaving(true);
      setSaveError(null);
      const error = await onSubmit(parsed, { photoUrl: null, verification: "none", detectedValue: null }, runDate);
      if (error) {
        setSaveError(error);
        setSaving(false);
      }
      return;
    }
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
    const entered = parsed;
    setSaving(true);
    setSaveError(null);
    const error = await onSubmit(
      entered,
      {
        photoUrl,
        verification: analysis.verification,
        detectedValue: analysis.detectedValue,
        proofKind,
        ...(proofKind === "display" ? { proofCode: proofCode.code } : {}),
        ...(proofKind === "screenshot" && !runMode ? { activityDate } : {}),
        media: { photoFileHash: media?.photoFileHash, photoDHash: media?.photoDHash },
      },
      runDate
    );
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
          <h3 className="text-base font-bold text-foreground">{runMode ? words.logLabel : "Submit Result"}</h3>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="mt-1 text-xs text-muted-2">{challenge.title}</p>

        {step === "form" && (
          <form onSubmit={runAnalysis} className="mt-4 space-y-4">
            {challenge.photoTimeTrial && challenge.myResult?.score != null && (
              <p className="flex items-start gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-meta text-amber-200" data-testid="attempt-warning">
                <AlertIcon size={12} className="mt-px text-amber-400" />
                Your best so far: {formatChallengeScore(challenge, challenge.myResult.score)}. Only your best counts: if this attempt is faster it replaces
                that result; if not, your best stays.
              </p>
            )}
            <div>
              <label className="text-xs font-medium text-muted" htmlFor="result-value">
                {runMode ? words.amountLabel : timeMode ? "Your time (h:mm:ss or mm:ss)" : `Your result (${challenge.unit})`}
              </label>
              <input
                id="result-value"
                autoFocus
                inputMode={timeMode ? "text" : runMode && sport.unit !== "mi" ? "numeric" : "decimal"}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={runMode ? words.placeholder : timeMode ? "e.g. 24:35" : "e.g. 12.4"}
                className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
              />
              {runMode && sport.unit === "m" && parsed > 0 && (
                <p className="mt-0.5 text-meta text-muted-2">{approxDistance(parsed)}</p>
              )}
            </div>

            {runMode && (
              <div>
                <label className="text-xs font-medium text-muted" htmlFor="run-date">
                  {proofKind === "screenshot" ? `Activity date (as shown in the screenshot)` : `Day of the ${words.noun}`}
                </label>
                <input
                  id="run-date"
                  type="date"
                  required
                  min={challenge.startDay}
                  max={lastRunDay}
                  value={runDate || ""}
                  onChange={(e) => setRunDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground focus:border-rival-red focus:outline-none"
                />
                <p className="mt-0.5 text-meta text-muted-2">
                  Any day from {formatRunDay(challenge.startDay)} to today counts, even before you joined. Two{" "}
                  {words.noun}s that day? Log each one on its own.
                </p>
              </div>
            )}

            {runMode && parsed > sport.reviewOver && parsed <= sport.maxPerLog && (
              <p className="flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-meta text-amber-400">
                <AlertIcon size={12} className="mt-px" />
                A single {words.noun} over {formatAmount(challenge.sport, sport.reviewOver)} counts right away and is checked by an admin.
              </p>
            )}
            {runMode && parsed > sport.maxPerLog && (
              <p className="text-meta text-rival-red">One {words.noun} can be at most {formatAmount(challenge.sport, sport.maxPerLog)}.</p>
            )}

            {runMode && runDate && countsToward && (
              <div>
                <p className="text-xs font-medium text-muted">Counts toward</p>
                <ul className="mt-1 space-y-0.5 text-meta text-foreground-secondary">
                  {countsToward(runDate).map((c) => (
                    <li key={c.id} className="flex items-center gap-1.5">
                      <CheckIcon size={11} className="text-rival-red" /> {c.title}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!noProof && <ProofKindPicker value={proofKind} onChange={setProofKind} />}
            {!noProof && proofKind && <ProofCodeCard proofCode={proofCode} use={proofKind} />}
            {!noProof && proofKind === "screenshot" && !runMode && (
              <div>
                <label className="text-xs font-medium text-muted" htmlFor="activity-date">
                  Activity date (as shown in the screenshot)
                </label>
                <input
                  id="activity-date"
                  type="date"
                  required
                  min={challenge.startDay || undefined}
                  max={challenge.endDay && challenge.endDay < today ? challenge.endDay : today}
                  value={activityDate}
                  onChange={(e) => setActivityDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground focus:border-rival-red focus:outline-none"
                />
                {activityDate && !isDayInChallenge(challenge, activityDate) && (
                  <p className="mt-0.5 text-meta text-rival-red">The activity has to be inside the challenge dates.</p>
                )}
              </div>
            )}

            {!noProof && (
            <div>
              <p className="text-xs font-medium text-muted">
                Proof photo <span className="text-muted-3">(required)</span>
              </p>
              <p className="mt-0.5 text-meta text-muted-2">
                {runMode
                  ? words.proof
                  : "A photo or screenshot of your app, watch, or machine display showing your result."}{" "}
                Photos used before (by anyone) are flagged for review.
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
                  <span className="text-label uppercase">Add photo</span>
                </label>
              )}
              {photoError && <p className="mt-1 text-xs text-rival-red">{photoError}</p>}
            </div>
            )}

            <p className="flex items-start gap-1.5 text-meta text-muted-2">
              <AlertIcon size={12} className="mt-px text-amber-400" />
              By submitting, you confirm this result is accurate. Invalid results are removed, lose every point earned
              from this challenge, and cost 1 extra point.
            </p>

            {noProof && saveError && <p className="text-center text-xs text-rival-red">{saveError}</p>}
            <button
              type="submit"
              disabled={!canSubmit || saving}
              className="btn btn-primary w-full"
            >
              {saving ? "Saving…" : runMode ? `Log ${words.Noun}` : "Submit Result"}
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
                  className="btn btn-secondary flex-1"
                >
                  Try Again
                </button>
              )}
              <button
                onClick={finalize}
                disabled={saving}
                className="btn btn-primary flex-1"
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
function FlagResultModal({ challenge, entry, onClose, onFlagged }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("form"); // "form" | "sending" | "done"
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason) return;
    setStatus("sending");
    setError(null);
    const result = await submitFlag({
      challengeId: challenge.id,
      entryId: entry.id,
      reason,
      note: reason === "Other" ? note : null,
    });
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
              className="btn btn-primary mt-5 w-full"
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
              className="btn btn-primary mt-5 w-full"
            >
              {status === "sending" ? "Submitting…" : "Submit Flag"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function LeaveChallengeModal({ pointsEarned, pendingPoints = 0, rejoinNote, onCancel, onLeave }) {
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
          will be removed.{rejoinNote ? ` ${rejoinNote}` : ""}
        </p>
        {pointsEarned > 0 && (
          <p className="mt-2 text-sm font-semibold text-foreground-secondary">
            You&apos;ll also lose the {pointsEarned} point{pointsEarned === 1 ? "" : "s"} you earned from it.
          </p>
        )}
        {pendingPoints > 0 && (
          <p className="mt-2 text-sm font-semibold text-foreground-secondary">
            Your {pendingPoints} pending point{pendingPoints === 1 ? "" : "s"} will be removed.
          </p>
        )}
        {error && <p className="mt-2 text-xs text-rival-red">{error}</p>}
        <div className="mt-5 flex gap-2">
          <button
            autoFocus
            onClick={onCancel}
            className="btn btn-secondary flex-1"
          >
            Cancel
          </button>
          <button
            onClick={handleLeave}
            disabled={leaving}
            className="btn btn-primary flex-1"
          >
            {leaving ? "Leaving…" : "Leave"}
          </button>
        </div>
      </div>
    </div>
  );
}

// A leaderboard member's profile photo, or their initials when they have none (or it won't load).
function LeaderboardAvatar({ entry }) {
  const [failed, setFailed] = useState(false);
  const showPhoto = entry.avatarUrl && !failed;
  return (
    <span
      className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-raised text-xs font-bold text-foreground ${
        entry.isSelf ? "ring-2 ring-rival-red" : ""
      }`}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- runtime user upload from Supabase Storage
        <img src={entry.avatarUrl} alt="" loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : (
        entry.initials
      )}
    </span>
  );
}

// Running mileage goals: "24.5 / 30 mi" progress, the completion badge, and every logged run.
function RunningGoalProgress({ challenge, canEdit, onDeleteRun, onViewPhoto }) {
  const total = challenge.myResult?.score || 0;
  const runs = challenge.myResult?.runs || [];
  const left = Math.max(0, challenge.goalAmount - total);
  const words = goalWords(challenge.sport);
  const metric = challenge.unit === "m";
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-label uppercase text-muted-2">Your progress</p>
          <p className="mt-1 text-subheading text-foreground">{formatGoalProgress(challenge.sport, total, challenge.goalAmount)}</p>
          {metric && <p className="mt-0.5 text-meta text-muted-2">{approxDistance(total)}</p>}
        </div>
        <PointsStat challenge={challenge} />
      </div>
      <div
        className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface-raised"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={challenge.goalAmount}
        aria-valuenow={total}
        aria-label={`${words.amountWord[0].toUpperCase()}${words.amountWord.slice(1)} toward your goal`}
      >
        <div
          className={`h-full rounded-full transition-all ${challenge.completed ? "bg-emerald-500" : "bg-rival-red"}`}
          style={{ width: `${challenge.progress}%` }}
        />
      </div>
      {challenge.completed ? (
        <CompletionBanner detail={`Goal reached: ${challenge.prize} earned`} />
      ) : (
        <p className="mt-2 text-meta text-muted-2">{formatAmount(challenge.sport, left)} to go</p>
      )}

      {runs.length > 0 && (
        <div className="mt-4 space-y-3 border-t border-border-subtle pt-3">
          {groupRunsByDay(runs).map((day) => (
            <section key={day.date} aria-label={formatRunDay(day.date)}>
              <h4 className="flex items-baseline justify-between text-label uppercase text-muted-2">
                <span>{formatRunDay(day.date)}</span>
                <span className="normal-case">
                  {day.runs.length > 1 ? `${day.runs.length} ${words.noun}s · ` : ""}
                  {formatAmount(challenge.sport, day.miles)}
                </span>
              </h4>
              <ul className="mt-1 divide-y divide-border-subtle">
                {day.runs.map((run, i) => (
                  <li key={run.id} className="flex items-center gap-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => onViewPhoto(run.photoUrl)}
                      className="shrink-0 overflow-hidden rounded-md border border-border-subtle"
                      aria-label={`View ${words.noun} photo`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                      <img src={run.photoUrl} alt="" loading="lazy" className="h-9 w-9 object-cover" />
                    </button>
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-semibold text-foreground">{formatAmount(challenge.sport, run.miles)}</span>
                      {day.runs.length > 1 && (
                        <span className="block text-meta text-muted-2">
                          {words.Noun} {day.runs.length - i}
                        </span>
                      )}
                    </span>
                    <StatusPill verification={run.verification} />
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onDeleteRun(run)}
                        aria-label={`Delete ${formatAmount(challenge.sport, run.miles)} ${words.noun}`}
                        className="min-h-8 rounded-full px-2 text-label text-muted-2 hover:bg-rival-red/10 hover:text-rival-red"
                      >
                        Delete
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

// After a run is saved: every challenge it counted toward.
function RunSavedSheet({ challenge, saved, onClose }) {
  const words = goalWords(challenge.sport);
  const sport = goalSport(challenge);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-saved-title"
      onClick={onClose}
    >
      <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
          <CheckIcon size={18} />
        </span>
        <h3 id="run-saved-title" className="mt-3 text-center text-base font-bold text-foreground">
          {words.Noun} logged{saved.earned ? ` · +${saved.earned} point${saved.earned === 1 ? "" : "s"}` : ""}
        </h3>
        <p className="mt-3 text-label uppercase text-muted-2">Counted toward</p>
        <ul className="mt-1.5 divide-y divide-border-subtle rounded-xl border border-border-subtle">
          {saved.countedToward.map((c) => (
            <li key={c.id} className="flex items-center gap-2 px-3 py-2.5 text-body text-foreground">
              <CheckIcon size={14} className="shrink-0 text-rival-red" />
              <span className="min-w-0 flex-1">{c.title}</span>
              {c.goalReached && <span className="shrink-0 text-label text-emerald-400">Goal reached 🏅</span>}
            </li>
          ))}
        </ul>
        {saved.needsReview && (
          <p className="mt-3 flex items-start gap-1.5 text-meta text-muted-2">
            <AlertIcon size={12} className="mt-px text-amber-400" />
            A single {words.noun} over {formatAmount(challenge.sport, sport.reviewOver)} is checked by an admin. It counts in the
            meantime.
          </p>
        )}
        <button autoFocus onClick={onClose} className="btn btn-primary mt-5 w-full">
          Done
        </button>
      </div>
    </div>
  );
}

// Competition divisions (HYROX Wall Balls: Open / Pro; split DEKA Box Overs: Step / Jump): the
// member's own, switchable until their first result.
function CompetitionDivisionLine({ challenge, canChange, onError }) {
  const { joinChallenge } = useChallenges();
  const [busy, setBusy] = useState(false);
  const current = challenge.myResult?.competitionDivision || null;
  const change = async (key) => {
    if (key === current) return;
    setBusy(true);
    const result = await joinChallenge(challenge.id, null, null, null, { competitionDivision: key });
    setBusy(false);
    if (!result.ok) onError(result.error);
  };
  return (
    <div className="mt-1 flex items-center gap-2 text-meta text-muted-2" data-testid="my-competition-division">
      <span className="capitalize">{divisionNoun(challenge)}:</span>
      {canChange ? (
        <select
          value={current || ""}
          disabled={busy}
          onChange={(e) => change(e.target.value)}
          aria-label={`Your ${divisionNoun(challenge)}`}
          className="rounded-lg border border-border-subtle bg-surface px-2 py-1 text-meta font-semibold text-foreground"
        >
          {!current && <option value="">Pick one</option>}
          {challenge.competitionDivisions.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </select>
      ) : (
        <span className="font-semibold text-foreground">{competitionDivisionLabel(challenge, current) || "—"}</span>
      )}
    </div>
  );
}

// Who the top-3 places (and their video review) go to: per competition division (HYROX Wall
// Balls, app/lib/hyroxWallBalls.js), per Men / Women (DIVISION_AWARDS), or overall.
function topThreeScope(challenge, long = false) {
  if (challenge?.competitionDivisions && challenge.awardsByCompetitionDivision) {
    return ` in each ${divisionNoun(challenge)} (${challenge.competitionDivisions.map((d) => d.label).join(" and ")})`;
  }
  if (DIVISION_AWARDS) return long ? " in each division (Men and Women)" : " in each division";
  return " overall";
}

// `preview`: a challenge object to show as members will see it (Admin > Challenges), with every
// action turned off.
export default function ChallengeDetail({ id, openSubmit = false, preview = null }) {
  const router = useRouter();
  const { challenges, loaded, leaveChallenge, submitResult, logRun, deleteRun, videoRetentionDays } = useChallenges();
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [flagTarget, setFlagTarget] = useState(null);
  const { user } = useAuth();
  const { flaggedKeys, markFlagged } = useMyFlags();
  // Arriving via a card's "Submit Results" button (`?submit=1`) opens the submit screen right away.
  const [showModal, setShowModal] = useState(openSubmit);
  const [toast, setToast] = useState(null); // { text, tone: "red" | "neutral" }
  const [showJoin, setShowJoin] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [videoUrl, setVideoUrl] = useState(null);
  const [runSaved, setRunSaved] = useState(null); // { countedToward, earned, needsReview }
  // HYROX machine tests: the leaderboard's division tab (null: the member's own, else Men) and age group.
  const [divisionTab, setDivisionTab] = useState("all");
  const [ageGroupTab, setAgeGroupTab] = useState("all");
  // HYROX Wall Balls: which competition division's leaderboard (Open / Pro); null: the member's own.
  const [compTab, setCompTab] = useState(null);

  const challenge = preview || challenges.find((c) => c.id === id);
  // Strength training challenges have no leaderboard.
  const board = useChallengeLeaderboard(id, Boolean(challenge?.joined) && !isTrainingChallenge(challenge));
  // After it ends: the dispute window and any dispute the member is part of (challengeDisputes.js).
  const disputes = useChallengeDisputes(id, Boolean(challenge?.joined && challenge?.ended) && !isTrainingChallenge(challenge));
  const [disputeTarget, setDisputeTarget] = useState(null);

  const showToast = (text, tone = "red", ms = 2500) => {
    setToast({ text, tone });
    setTimeout(() => setToast(null), ms);
  };

  // Drop `?submit=1` once it's been consumed so a refresh or back-navigation doesn't pop the
  // submit screen open again.
  useEffect(() => {
    if (openSubmit) router.replace(`/challenges/${id}`, { scroll: false });
  }, [openSubmit, id, router]);

  // Categories that haven't launched (challengeCategories.js) are closed to members; trainer/admin
  // accounts can open them to set challenges up.
  if (challenge && !preview && !canOpenChallenge(challenge, user?.isTrainer)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-400">
          Coming Soon
        </span>
        <p className="text-lg font-bold text-foreground">{challenge.category} challenges coming soon</p>
        <button
          onClick={() => router.push("/challenges")}
          className="rounded-full bg-rival-red px-5 py-2.5 text-sm font-bold text-white"
        >
          Back to Challenges
        </button>
      </div>
    );
  }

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

  // Strength training challenges: personal, logged progress, no points or leaderboard.
  if (challenge.hundredDays) return <HundredDaysDetail challenge={challenge} openLog={openSubmit} preview={Boolean(preview)} />;
  if (challenge.liftLog) return <LiftLogDetail challenge={challenge} openLog={openSubmit} preview={Boolean(preview)} />;
  if (isTrainingChallenge(challenge)) return <TrainingChallengeDetail challenge={challenge} openLog={openSubmit} preview={Boolean(preview)} />;

  // Strength competitive challenges: video results, top 3 reviewed before placement points.
  const competitive = isCompetitiveStrength(challenge);
  const noProofChallenge = Boolean(challenge.custom && challenge.proofType === "none");
  const placesPaid = !challenge.custom || (challenge.pointsEnabled && challenge.placementsEnabled);
  // HYROX machine tests: competitive, plus a monitor photo, a one-time code and divisions.
  const hyrox = isHyroxTest(challenge) || Boolean(challenge.monitorTest);
  // Best-of attempts: every competitive test, plus the photo time trials (fastest 400m / mile / 5K).
  const bestMode = competitive || Boolean(challenge.photoTimeTrial);
  const monitorWord = challenge.monitorUnit === "calories" ? "calories" : "meters";

  // Join opens the join screen (JoinWelcomeSheet); "I agree, let's go" there is what joins.
  const handleJoin = () => {
    if (preview) return;
    if (!user) return router.push("/login");
    setShowJoin(true);
  };

  // Returns an error message for the modal to show, or nothing on success.
  const handleLeave = async () => {
    const result = await leaveChallenge(challenge.id);
    if (!result.ok) return result.error;
    setShowLeaveConfirm(false);
    showToast("You left this challenge", "neutral");
  };

  const runningGoal = challenge.kind === "running-goal";

  // Running goals: a run counts toward every open running challenge the member has joined whose
  // dates include its day (the server decides; this is the preview), this one first.
  const runCountsToward = (date) =>
    [
      challenge,
      ...challenges.filter(
        (c) =>
          c.id !== challenge.id &&
          c.kind === "running-goal" &&
          (c.sport || "run") === (challenge.sport || "run") &&
          c.joined &&
          c.open &&
          !c.disqualified &&
          date >= c.startDay &&
          date <= c.endDay
      ),
    ];

  const handleSubmitResult = async (value, proof, runDate) => {
    if (runningGoal) {
      const result = await logRun(challenge.id, value, runDate, proof);
      if (!result.ok) return result.error;
      setShowModal(false);
      setRunSaved({
        countedToward: result.countedToward || [{ id: challenge.id, title: challenge.title, goalReached: result.goalReached }],
        earned: result.earned || 0,
        needsReview: Boolean(result.needsReview),
      });
      return;
    }
    const result = await submitResult(challenge.id, value, proof);
    if (!result.ok) return result.error;
    setShowModal(false);
    // Competitive attempts (challengeAttempts.js): say whether it beat the best.
    if (bestMode && result.improved === false) {
      return showToast(
        `Your best stays: ${scoreText(result.best)}. This attempt (${scoreText(result.attemptScore)}) didn't beat it${competitive ? ", so its video was deleted" : ""}.`,
        "neutral",
        6000
      );
    }
    if (bestMode && result.improved && result.previousBest != null) {
      return showToast(`New best: ${scoreText(value)} (was ${scoreText(result.previousBest)}).${competitive ? " Your previous video was deleted." : ""}`, "neutral", 6000);
    }
    showToast(
      result.finished
        ? `${competitive ? "Video submitted" : "Result submitted"} · ${result.earned} pts earned`
        : result.earned
          ? `Result submitted · +${result.earned} point${result.earned === 1 ? "" : "s"}`
          : competitive
            ? "Video replaced"
            : "Result updated"
    );
  };

  const handleDeleteRun = async (run) => {
    const others = challenges.filter((c) => c.id !== challenge.id && c.myResult?.runs?.some((r) => r.id === run.id)).length;
    const where = others > 0 ? ` It comes off this challenge and ${others} other${others === 1 ? "" : "s"} it counted toward.` : " It comes off your total.";
    const words = goalWords(challenge.sport);
    if (!window.confirm(`Delete your ${formatAmount(challenge.sport, run.miles)} ${words.noun}?${where}`)) return;
    const result = await deleteRun(challenge.id, run.id);
    if (!result.ok) showToast(result.error, "neutral");
    else showToast(`${words.Noun} deleted`, "neutral");
  };

  const canAct = challenge.open && !challenge.disqualified && !challenge.paused && !preview;
  const scoreText = (score) => formatChallengeScore(challenge, score);
  const custom = Boolean(challenge.custom);
  // Leaderboard views (app/lib/leaderboardDivisions.js): Overall, Men or Women, and an optional age
  // group. Display only: places and their points go by the overall rank (unless DIVISION_AWARDS).
  // In a filtered view the number shown is the place within that view.
  const shownDivision = divisionTab;
  const filtered = shownDivision !== "all" || ageGroupTab !== "all";
  // Competition divisions (HYROX Wall Balls): each has its own leaderboard; the Men / Women and age
  // views filter within it.
  const compDivisions = challenge.competitionDivisions || null;
  const shownComp = compDivisions ? compTab || challenge.myResult?.competitionDivision || compDivisions[0].key : null;
  const boardEntries = (board.entries || []).filter(
    (e) =>
      (!shownComp || e.competitionDivision === shownComp) &&
      (shownDivision === "all" || (e.division?.sex || null) === shownDivision) &&
      (ageGroupTab === "all" || e.division?.ageGroup === ageGroupTab)
  );
  const shownRank = (entry, i) => (filtered ? i + 1 : shownComp ? entry.competitionRank : entry.rank);
  const awardRank = (entry) => entry.awardRank ?? entry.rank;

  return (
    <div className={`flex flex-col bg-background ${preview ? "" : "min-h-screen"}`}>
      <header
        className={`${preview ? "hidden" : "sticky top-0 z-30 flex"} items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur`}
      >
        <button
          onClick={() => router.back()}
          aria-label="Back"
          className="text-foreground-secondary hover:text-foreground"
        >
          <BackIcon />
        </button>
        <h1 className="truncate text-base font-bold text-foreground">{challenge.title}</h1>
        {memberHiddenReason(challenge) && <AdminPreviewBadge detail={memberHiddenReason(challenge)} className="ml-auto" />}
      </header>

      <main className={`mx-auto w-full max-w-md flex-1 ${preview ? "pb-4" : "pb-32"}`}>
        {challenge.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image in the challenge-images bucket
          <img src={challenge.imageUrl} alt="" className="aspect-[1200/630] w-full object-cover" />
        )}
        <div className="px-4 pt-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rival-red/10 px-3 py-1 text-meta font-semibold text-rival-red">
              <CategoryIcon category={challenge.category} size={15} />
              {challenge.category}
            </span>
            {challenge.postedDate && <span className="text-meta text-muted-2">Posted {challenge.postedDate}</span>}
          </div>
          <h2 className="mt-4 text-display text-foreground">{challenge.title}</h2>
          <FormatPicker challenge={challenge} />
          <p className="mt-2 text-body text-muted">{challenge.summary}</p>
          {challenge.paused && (
            <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-meta font-semibold text-amber-400">
              This challenge is paused. Joining and new results are on hold for now.
            </p>
          )}

          {challenge.joined && (
            <div
              className={`mt-6 rounded-2xl border p-4 ${
                challenge.disqualified ? "border-rival-red/40 bg-rival-red/5" : "border-border-subtle bg-surface"
              }`}
            >
              {challenge.disqualified ? (
                <p className="flex items-start gap-2 text-body text-foreground-secondary">
                  <AlertIcon size={16} className="mt-1 text-rival-red" />
                  Your result was marked invalid after review and removed from the leaderboard.
                </p>
              ) : runningGoal ? (
                <RunningGoalProgress challenge={challenge} canEdit={challenge.open} onDeleteRun={handleDeleteRun} onViewPhoto={setLightboxUrl} />
              ) : (
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-label uppercase text-muted-2">{competitive && challenge.myResult?.score != null ? "Your best" : "Your result"}</p>
                    <p className="mt-1 text-subheading text-foreground" data-testid="my-result">
                      {challenge.myResult?.score != null ? scoreText(challenge.myResult.score) : "Not submitted yet"}
                    </p>
                    {competitive && challenge.myResult?.attempts > 0 && (
                      <p className="mt-1 text-meta text-muted-2" data-testid="my-attempts">
                        Attempts: {challenge.myResult.attempts}
                        {challenge.open ? " · only your best counts" : ""}
                      </p>
                    )}
                    {competitive && challenge.myResult?.hasVideo && (
                      <p className="mt-1 text-meta text-muted-2">
                        {challenge.myResult.videoExpired
                          ? "Video expired"
                          : challenge.myResult.reviewStatus === "approved"
                            ? "Video approved"
                            : `Video submitted · the top 3${topThreeScope(challenge)} are reviewed`}
                      </p>
                    )}
                    {/* Video retention: after the 7-day notice, the date it goes and a download. */}
                    {competitive && challenge.myResult?.videoDeleteAfter && !challenge.myResult.videoExpired && (
                      <div className="mt-1 text-meta text-amber-400">
                        Your video will be deleted on{" "}
                        {new Date(challenge.myResult.videoDeleteAfter).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" })}.
                        <div>
                          <DownloadVideoButton challengeId={challenge.id} />
                        </div>
                      </div>
                    )}
                    {compDivisions && challenge.myResult && (
                      <CompetitionDivisionLine challenge={challenge} canChange={canAct && challenge.myResult.score == null} onError={(m) => showToast(m, "neutral")} />
                    )}
                    {challenge.myResult?.score != null && (challenge.myResult.proofCode || hyrox) && (
                      <p className="mt-1 text-meta text-muted-2">
                        {[
                          divisionLabel(challenge.myResult.division?.sex),
                          ageGroupLabel(challenge.myResult.division?.ageGroup),
                          challenge.myResult.proofCode ? `Code ${challenge.myResult.proofCode}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                  {(!custom || challenge.pointsEnabled) && <PointsStat challenge={challenge} />}
                </div>
              )}
              {!challenge.disqualified && <PointsStatusLine challenge={challenge} />}
            </div>
          )}

          <dl className="mt-6 grid grid-cols-2 gap-3">
            {runningGoal ? (
              <Fact
                label="Dates"
                value={challenge.dateRange}
                sub={challenge.upcoming ? `Starts ${challenge.startLabel}` : endsInLabel(challenge)}
                accent
              />
            ) : (
              <Fact
                label="Ends"
                value={challenge.endDate}
                sub={challenge.upcoming ? `Starts ${challenge.startLabel}` : endsInLabel(challenge)}
                accent
              />
            )}
            <Fact label="Goal" value={challenge.goal} />
            <Fact label="Prize" value={challenge.prize} />
            <Fact label="Joined" value={challenge.participants.toLocaleString()} />
          </dl>
        </div>

        <div className="mt-10 space-y-10 px-4">
          <GuideVideo url={guideVideoFor(challenge)} />
          <DetailSection title="The Workout">
            <p>{challenge.description}</p>
            {challenge.components && (
              <div className="mt-4 space-y-3 rounded-2xl border border-border-subtle bg-surface p-4">
                {challenge.components.map((c) => (
                  <div key={c.label}>
                    <div className="flex items-center justify-between text-meta">
                      <span className="text-foreground-secondary">{c.label}</span>
                      <span className="font-semibold text-foreground">
                        {formatCompactDistance(c.current)}
                        {c.goal != null && <span className="text-muted-2">/{formatCompactDistance(c.goal)}</span>}{" "}
                        <span className="font-normal text-muted-2">{c.unit}</span>
                      </span>
                    </div>
                    {c.goal != null && (
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                        <div
                          className="h-full rounded-full bg-rival-red"
                          style={{ width: `${Math.min(100, Math.round((c.current / c.goal) * 100))}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </DetailSection>

          <DetailSection title={runningGoal ? (challenge.sport && challenge.sport !== "run" ? "How to Log Sessions" : "How to Log Runs") : "How to Submit"}>
            <ol className="space-y-4">
              {(runningGoal
                ? [
                    ...goalWords(challenge.sport).howTo,
                    `Your ${goalWords(challenge.sport).noun}s add up toward ${formatAmount(challenge.sport, challenge.goalAmount)}. Reach it before ${challenge.endDate} ends to earn the completion badge.`,
                  ]
                : custom
                  ? customHowTo(challenge)
                : challenge.howTo
                  ? challenge.howTo
                : hyrox
                  ? [
                      `Set the monitor to ${challenge.lowerIsBetter ? "the distance" : "the time"} before you start, and set your phone up at the side so the monitor is readable.`,
                      "Tap Submit Results to get your one-time code (valid 30 minutes). Show it on screen or say it in the video.",
                      "Do the test. Film the end of the effort with you and the monitor both in view, and take a photo of the final screen.",
                      `Enter your ${challenge.lowerIsBetter ? "time (m:ss.t)" : monitorWord}, then attach the photo and the video.`,
                    ]
                : challenge.weightLabelInVideo
                  ? [
                      challenge.divisionStandards
                        ? "Check your division's ball and target, and read the movement standard below."
                        : `Check the ${challenge.equipment ? `${challenge.equipment.item} ${challenge.equipment.measure}` : "ball weight"} and read the movement standard below.`,
                      "Tap Submit Results to get your one-time code (valid 30 minutes).",
                      `Start filming on ${challenge.equipment?.inVideo || "the ball's weight label"}, so it's readable.`,
                      `Do the full set with a ${challenge.seconds === 60 ? "1-minute" : `${challenge.seconds}-second`} timer, your whole body and the ${challenge.equipment?.item || "ball"} in frame${challenge.divisionStandards ? " and the target" : ""}.`,
                      `End by showing or saying your code (at most ${challenge.videoMaxSeconds} seconds in all), then enter your rep count and attach the video.`,
                    ]
                : challenge.maxRepTest
                  ? [
                      "Read the movement standard below before you record.",
                      "Tap Submit Results to get your one-time code (valid 30 minutes).",
                      `Set up your phone side-on so your whole body and a ${challenge.seconds === 60 ? "1-minute" : `${challenge.seconds}-second`} timer are in frame.`,
                      `Do as many ${challenge.unit} as you can, then show or say your code (at most ${challenge.videoMaxSeconds} seconds in all).`,
                      "Enter your rep count and attach the video.",
                    ]
                : isDekaTest(challenge)
                  ? [
                      "Read the movement standard below before you record.",
                      "Tap Submit Results to get your one-time code (valid 30 minutes).",
                      `Set up your phone so your whole body, the ball and a ${challenge.seconds}-second timer are in frame, and show or say your code.`,
                      `Film the full burst (at most ${challenge.videoMaxSeconds} seconds), then enter your rep count and attach the video.`,
                    ]
                : challenge.catalogMaxReps
                  ? [
                      "Read the movement standard below before you record.",
                      "Tap Submit Results to get your one-time code (valid 30 minutes).",
                      challenge.seconds
                        ? `Set up your phone so your whole body and a ${challenge.seconds === 60 ? "1-minute" : `${challenge.seconds}-second`} timer are in frame.`
                        : "Set up your phone so your whole body is in frame for the whole set.",
                      `Do as many ${challenge.unit === "reps" ? "reps" : challenge.unit} as you can${challenge.seconds ? "" : " in one unbroken set"}, then show or say your code (at most ${challenge.videoMaxSeconds} seconds in all).`,
                      "Enter your rep count and attach the video.",
                    ]
                : competitive
                  ? [
                      "Set up your phone so your whole body and the timer are in frame.",
                      `Start the ${challenge.seconds}-second timer and do as many push-ups as you can.`,
                      "Tap Submit Results, enter your count and attach the video.",
                    ]
                  : [
                      "Finish the workout and take a photo or screenshot that clearly shows your result.",
                      `Tap Submit Results and enter your result in ${challenge.unit}.`,
                      "Attach your photo. Matching photos are confirmed instantly; anything else goes to review.",
                    ]
              ).map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rival-red/10 text-meta font-bold text-rival-red">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </DetailSection>

          <DetailSection title="Rules">
            <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
              {custom ? (
                customRules(challenge).map((rule) => <li key={rule}>{rule}</li>)
              ) : (
              <>
              {runningGoal ? (
                <>
                  <li>
                    Runs from {formatRunDay(challenge.startDay)} 12:00 AM to {formatRunDay(challenge.endDay)} 11:59 PM
                    Central, the same for everyone.
                  </li>
                  <li>
                    Join any time before it starts. Joining closes at {challenge.startLabel} 12:00 AM Central, and
                    after that you can join{" "}
                    {challenge.period === "weekly" ? "next week's challenge, starting Monday" : "next month's challenge, starting on the 1st"}.
                  </li>
                </>
              ) : (
                <li>
                  Complete it between {challenge.startDate} and {challenge.endDate}.
                </li>
              )}
              <li>
                {runningGoal
                  ? `Every run you log adds to your total. Ranked by total miles. ${
                      challenge.period === "weekly" ? "A new week starts every Monday." : "A new month starts on the 1st."
                    }`
                  : hyrox
                    ? `Ranked by ${challenge.lowerIsBetter ? "fastest time" : `most ${monitorWord}`}. ${ATTEMPTS_RULE} You can take any number of different tests.`
                    : challenge.photoTimeTrial
                      ? `Ranked by fastest time. ${ATTEMPTS_RULE}`
                    : competitive
                      ? `Ranked by ${challenge.lowerIsBetter ? "fastest time" : challenge.unit}. ${ATTEMPTS_RULE}`
                      : `Ranked by ${challenge.unit}. A new submission replaces your previous one.`}
              </li>
              <li>
                Every result needs {hyrox ? "a photo of the final monitor screen, a video and your one-time code" : competitive ? "a video" : challenge.photoTimeTrial ? "a GPS app screenshot or a treadmill photo" : "photo proof"}, and any member can flag one that looks wrong.
              </li>
              {competitive && <li>{retentionRule(videoRetentionDays)}</li>}
              {bestMode && <li>The top 3 results{topThreeScope(challenge)} are reviewed before placement points are paid.</li>}
              <li>Invalid results are removed and lose all points from this challenge, plus 1.</li>
              </>
              )}
              {!noProofChallenge && (
                <li>
                  {competitive
                    ? "Tap Submit to get a one-time code (valid 30 minutes) and show it on screen or say it in your video."
                    : "Tap Submit or Log to get a one-time code (valid 30 minutes). A display photo (watch, treadmill, machine monitor) must show the code in the same photo; an app screenshot needs no code, but its activity date has to be inside the challenge dates."}
                </li>
              )}
              {!noProofChallenge && <li>Photos and videos that were used before (by anyone, in any challenge) are flagged for review.</li>}
              <li>
                The leaderboard has Overall, Men, Women and age-group views (set your gender and birth year in Settings to show up in them).{placesPaid ? ` Place points go to the top 3${topThreeScope(challenge)}.` : ""}
              </li>
            </ul>
          </DetailSection>

          {challenge.safetyNote && (
            <DetailSection title="Safety">
              <p className="rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-amber-200" data-testid="safety-note">
                {challenge.safetyNote}
              </p>
            </DetailSection>
          )}
          {challenge.proofRules && (
            <DetailSection title="Proof Rules">
              <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
                {challenge.proofRules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </DetailSection>
          )}
          {hyrox ? (
            <>
              {challenge.settingsGroup && (
                <DetailSection title="Movement Standard">
                  <MovementStandard challenge={challenge} />
                </DetailSection>
              )}
              <DetailSection title="Setup Tips">
                <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
                  {SETUP_TIPS.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </DetailSection>
              <DetailSection title="Proof Rules">
                <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
                  {challenge.standard.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </DetailSection>
            </>
          ) : (
            competitive && (
              <>
                {hasEquipmentStandard(challenge) && (
                  <DetailSection title={challenge.divisionStandards ? "Division Standards" : "Equipment"}>
                    <EquipmentStandard challenge={challenge} division={challenge.myResult?.competitionDivision} />
                  </DetailSection>
                )}
                {challenge.settingsGroup && (
                  <DetailSection title="Movement Standard">
                    <MovementStandard challenge={challenge} />
                  </DetailSection>
                )}
                <DetailSection title="Video Rules">
                  <VideoRules challenge={challenge} />
                </DetailSection>
              </>
            )
          )}

          <DetailSection title="How to earn points">
            <PointsGuide challenge={challenge} runningGoal={runningGoal} competitive={competitive} />
          </DetailSection>
        </div>

        <section className="mt-10">
          <div className="flex items-center justify-between px-4">
            <div className="flex items-center gap-3">
              <h3 className="text-heading text-foreground">Leaderboard</h3>
              {challenge.joined && challenge.ended && (
                <span className="rounded-full bg-surface-raised px-2.5 py-1 text-label uppercase text-muted">Final</span>
              )}
              {challenge.joined && !challenge.ended && (
                <span className="flex items-center gap-1.5 rounded-full bg-rival-red/10 px-2.5 py-1 text-label uppercase text-rival-red">
                  <span className="h-1.5 w-1.5 animate-pulse-live rounded-full bg-rival-red" />
                  Live
                </span>
              )}
            </div>
          </div>

          {challenge.joined && challenge.ended && <DisputePanel view={disputes.data} onChanged={disputes.reload} />}

          {!challenge.joined ? (
            <div className="mx-4 mt-4 flex flex-col items-center rounded-3xl border border-dashed border-border-subtle bg-surface px-6 py-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-raised text-muted-2">
                <LockIcon />
              </span>
              <p className="mt-4 text-subheading text-foreground">Join to see the leaderboard</p>
              <p className="mt-1 text-meta text-muted-2">
                {challenge.participants.toLocaleString()} athletes are already competing.
              </p>
            </div>
          ) : board.loading ? (
            <p className="mx-4 mt-4 rounded-2xl border border-border-subtle bg-surface p-5 text-center text-meta text-muted-2">
              Loading leaderboard…
            </p>
          ) : board.error ? (
            <p className="mx-4 mt-4 rounded-2xl border border-border-subtle bg-surface p-5 text-center text-meta text-rival-red">
              {board.error}
            </p>
          ) : (
            <>
            {(
              <div className="mx-4 mt-4 space-y-2">
                {compDivisions && (
                  <div className="flex gap-1 rounded-full bg-surface-raised p-1" role="tablist" aria-label={divisionNoun(challenge) === "division" ? "Division" : "Style"}>
                    {compDivisions.map((d) => (
                      <button
                        key={d.key}
                        type="button"
                        role="tab"
                        aria-selected={shownComp === d.key}
                        onClick={() => setCompTab(d.key)}
                        className={`flex-1 rounded-full px-3 py-1.5 text-meta font-bold ${
                          shownComp === d.key ? "bg-foreground text-background" : "text-muted hover:text-foreground"
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex gap-2" role="tablist" aria-label="Leaderboard view">
                  {[{ key: "all", label: "Overall" }, ...DIVISIONS].map((d) => (
                    <button
                      key={d.key}
                      type="button"
                      role="tab"
                      aria-selected={shownDivision === d.key}
                      onClick={() => setDivisionTab(d.key)}
                      className={`flex-1 rounded-full px-3 py-2 text-meta font-bold ${
                        shownDivision === d.key ? "bg-rival-red text-white" : "bg-surface-raised text-muted hover:text-foreground"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center justify-between gap-3 text-meta text-muted-2">
                  Age group
                  <select
                    value={ageGroupTab}
                    onChange={(e) => setAgeGroupTab(e.target.value)}
                    className="rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-meta text-foreground"
                  >
                    <option value="all">All ages</option>
                    {AGE_GROUPS.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {filtered && boardEntries.length === 0 ? (
              <p className="mx-4 mt-4 rounded-2xl border border-border-subtle bg-surface p-5 text-center text-meta text-muted-2">
                No results in this view yet.
              </p>
            ) : (
            <ul className="mx-4 mt-4 divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border-subtle bg-surface">
              {boardEntries.map((entry, i) => (
                <li
                  key={entry.id}
                  className={`flex items-center gap-3 px-4 py-3.5 ${entry.isSelf ? "bg-rival-red/5" : ""}`}
                >
                  <span
                    className={`w-6 shrink-0 text-meta font-bold ${
                      shownRank(entry, i) === 1
                        ? "text-yellow-400"
                        : shownRank(entry, i) === 2
                        ? "text-foreground-secondary"
                        : shownRank(entry, i) === 3
                        ? "text-orange-400"
                        : "text-muted-2"
                    }`}
                  >
                    {shownRank(entry, i)}
                  </span>
                  <LeaderboardAvatar entry={entry} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-body font-medium text-foreground">
                      {entry.name}
                      {entry.isSelf && <span className="text-label uppercase text-rival-red">You</span>}
                      {entry.bonus > 0 && (
                        <span className="rounded-full bg-rival-red/10 px-2 py-0.5 text-label text-rival-red">
                          +{entry.bonus}
                        </span>
                      )}
                      {entry.pendingBonus > 0 && (
                        <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-label text-amber-400">
                          +{entry.pendingBonus} pending
                        </span>
                      )}
                      {disputes.data?.underReview?.includes(entry.id) && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-label text-amber-400">Under review</span>
                      )}
                    </span>
                    {entry.proof && "reviewStatus" in entry.proof ? (
                      <span className="mt-1 flex items-center gap-2">
                        {entry.proof.videoUrl ? (
                          <button
                            type="button"
                            onClick={() => setVideoUrl(entry.proof.videoUrl)}
                            className="flex min-h-8 items-center gap-1 rounded-full bg-surface-raised px-2.5 text-label text-foreground-secondary hover:text-foreground"
                            aria-label={`Watch ${entry.name}'s video`}
                          >
                            ▶ Watch
                          </button>
                        ) : (
                          <span className="text-label text-muted-3">{entry.proof.videoExpired ? "Video expired" : "Video unavailable"}</span>
                        )}
                        {/* HYROX machine tests: the photo of the final monitor screen too. */}
                        {entry.proof.photoUrl && (
                          <button
                            type="button"
                            onClick={() => setLightboxUrl(entry.proof.photoUrl)}
                            className="overflow-hidden rounded-md border border-border-subtle"
                            aria-label={`View ${entry.name}'s monitor photo`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                            <img src={entry.proof.photoUrl} alt="" loading="lazy" className="h-8 w-8 object-cover" />
                          </button>
                        )}
                        {entry.division?.ageGroup && (
                          <span className="text-label text-muted-3">{ageGroupLabel(entry.division.ageGroup)}</span>
                        )}
                        {entry.proof.reviewStatus === "approved" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                            <CheckIcon size={10} /> Approved
                          </span>
                        ) : (
                          awardRank(entry) <= 3 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                              <AlertIcon size={10} /> In review
                            </span>
                          )
                        )}
                      </span>
                    ) : entry.proof && (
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
                    <span className="text-right text-body font-semibold text-foreground">
                      {custom || challenge.scoreFormat ? (
                        <>
                          {scoreText(entry.score)}
                        </>
                      ) : (
                        <>
                          {entry.score.toLocaleString()}
                          <span className="ml-1 text-meta font-normal text-muted-2">{challenge.unit}</span>
                        </>
                      )}
                    </span>
                    {/* After it ends, finishers dispute a result (once per challenge) instead of flagging it. */}
                    {disputes.data?.canDispute && !entry.isSelf && !entry.noResult && !disputes.data.underReview?.includes(entry.id) ? (
                      <button
                        type="button"
                        onClick={() => setDisputeTarget(entry)}
                        aria-label={`Dispute ${entry.name}'s result`}
                        className="-my-1.5 -mr-2 flex min-h-8 items-center gap-1 rounded-full px-2 text-label text-muted-2 hover:bg-rival-red/10 hover:text-rival-red"
                      >
                        <FlagIcon size={12} /> Dispute
                      </button>
                    ) : (
                    /* No flagging your own result; flagging needs a signed-in account to dedupe on. */
                    !entry.isSelf && !entry.noResult && user?.email &&
                      (flaggedKeys.has(resultKey(challenge.id, entry.id)) ? (
                        <span className="flex items-center gap-1 text-label text-muted-3">
                          <FlagIcon size={12} /> Flagged
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setFlagTarget(entry)}
                          aria-label={`Flag ${entry.name}'s result`}
                          className="-my-1.5 -mr-2 flex min-h-8 items-center gap-1 rounded-full px-2 text-label text-muted-2 hover:bg-rival-red/10 hover:text-rival-red"
                        >
                          <FlagIcon size={12} /> Flag
                        </button>
                      ))
                    )}
                  </span>
                </li>
              ))}
            </ul>
            )}
            </>
          )}
        </section>
        {challenge.joined && !challenge.ended && !challenge.disqualified && (
          <div className="mt-10 flex justify-center px-4">
            <button
              onClick={() => setShowLeaveConfirm(true)}
              className="min-h-11 rounded-full px-4 text-meta font-semibold text-muted-2 underline-offset-4 hover:text-rival-red hover:underline"
            >
              Leave Challenge
            </button>
          </div>
        )}
        {!preview && <ChallengeStartLine challenge={challenge} />}
      </main>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-28 left-1/2 z-40 -translate-x-1/2 rounded-full px-5 py-2.5 text-meta font-semibold shadow-lg ${
            toast.tone === "neutral" ? "bg-surface-raised text-foreground" : "bg-rival-red text-white"
          }`}
        >
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            {toast.text} {toast.tone !== "neutral" && <CheckIcon size={12} />}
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
        ) : challenge.disqualified ? (
          <p className="py-3 text-center text-meta font-medium text-muted-2">Result removed after review</p>
        ) : challenge.ended ? (
          <p className="py-3 text-center text-meta font-medium text-muted-2">
            This challenge ended {challenge.endDate}
            {challenge.myResult?.placement
              ? ` · You placed #${challenge.myResult.placement}${
                  challenge.awardsByCompetitionDivision && challenge.myResult.competitionDivision
                    ? ` (${competitionDivisionLabel(challenge, challenge.myResult.competitionDivision)})`
                    : DIVISION_AWARDS && challenge.myResult.division
                      ? ` (${divisionLabel(challenge.myResult.division.sex)})`
                      : ""
                }`
              : ""}
          </p>
        ) : challenge.joined && challenge.upcoming ? (
          <div className="flex items-center gap-3">
            <span className="btn btn-accent-outline pointer-events-none px-4">
              <CheckIcon size={16} /> Joined
            </span>
            <span className="btn btn-secondary pointer-events-none flex-1 text-muted">Starts {challenge.startLabel}</span>
          </div>
        ) : challenge.joined ? (
          <div className="flex items-center gap-3">
            <span className="btn btn-accent-outline pointer-events-none px-4">
              <CheckIcon size={16} /> Joined
            </span>
            <button onClick={() => setShowModal(true)} disabled={challenge.paused} className="btn btn-primary flex-1">
              {runningGoal ? goalWords(challenge.sport).logLabel : competitive && challenge.myResult?.score != null ? "Beat your best" : "Submit Results"}
            </button>
          </div>
        ) : (
          <>
            <button onClick={handleJoin} disabled={!challenge.joinable || challenge.paused} className="btn btn-primary w-full">
              {!user
                ? "Sign In to Join"
                : challenge.paused
                  ? "Paused"
                  : challenge.joinable
                    ? challenge.upcoming
                      ? `Join · Starts ${challenge.startLabel}`
                      : "Join Challenge"
                    : (runningGoal || custom) && isRunningGoalJoinClosed(challenge)
                      ? "Joining Closed"
                      : "Not Open Yet"}
            </button>
          </>
        )}
      </div>

      {showModal && challenge.joined && canAct && hyrox && (
        <HyroxSubmitModal challenge={challenge} onClose={() => setShowModal(false)} onSubmit={handleSubmitResult} />
      )}
      {showModal && challenge.joined && canAct && competitive && !hyrox && (
        <CompetitiveSubmitModal challenge={challenge} onClose={() => setShowModal(false)} onSubmit={handleSubmitResult} />
      )}
      {showModal && challenge.joined && canAct && !competitive && (
        <SubmitResultModal
          challenge={challenge}
          onClose={() => setShowModal(false)}
          onSubmit={handleSubmitResult}
          countsToward={runningGoal ? runCountsToward : null}
        />
      )}
      {runSaved && <RunSavedSheet challenge={challenge} saved={runSaved} onClose={() => setRunSaved(null)} />}
      {showJoin && !challenge.joined && (
        <JoinWelcomeSheet
          challenge={challenge}
          onClose={() => setShowJoin(false)}
          onJoined={() => {
            setShowJoin(false);
            showToast(custom && !challenge.pointsEnabled ? "Joined" : `Joined · ${FINISH_POINTS} pts pending`);
          }}
        />
      )}

      {flagTarget && (
        <FlagResultModal
          challenge={challenge}
          entry={flagTarget}
          onClose={() => setFlagTarget(null)}
          onFlagged={() => markFlagged(resultKey(challenge.id, flagTarget.id))}
        />
      )}

      {disputeTarget && (
        <DisputeModal
          challenge={challenge}
          entry={disputeTarget}
          onClose={() => setDisputeTarget(null)}
          onFiled={() => {
            setDisputeTarget(null);
            disputes.reload();
            showToast("Dispute sent to the judges", "neutral");
          }}
        />
      )}

      {showLeaveConfirm && (
        <LeaveChallengeModal
          pointsEarned={challenge.myResult?.pointsEarned ?? 0}
          pendingPoints={challenge.myResult?.pendingPoints ?? 0}
          rejoinNote={runningGoal && !challenge.joinable ? "Joining closed when this challenge started, so you can't rejoin." : null}
          onCancel={() => setShowLeaveConfirm(false)}
          onLeave={handleLeave}
        />
      )}

      {lightboxUrl && <PhotoLightbox photoUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
      {videoUrl && <VideoLightbox url={videoUrl} onClose={() => setVideoUrl(null)} />}
    </div>
  );
}
