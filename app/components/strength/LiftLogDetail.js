"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import FormatPicker from "@/app/components/FormatPicker";
import MovementStandard from "@/app/components/strength/MovementStandard";
import CategoryIcon, { AlertIcon, CheckIcon } from "@/app/components/CategoryIcon";
import JoinWelcomeSheet from "@/app/components/JoinWelcomeSheet";
import { ChallengeStartLine } from "@/app/components/KairosChallengeLines";
import { ProofCodeCard, codeReady, useProofCode } from "@/app/components/ProofCode";
import { VideoLightbox } from "@/app/components/strength/CompetitiveSubmitModal";
import GuideVideo from "@/app/components/GuideVideo";
import { guideVideoFor } from "@/app/lib/guideVideos";
import { BackIcon, Fact, LeaveModal, PersonalChallengeLabel, Section } from "@/app/components/strength/TrainingChallengeDetail";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { fetchLiftStatus, fetchLiftVideo } from "@/app/lib/liftClient";
import { checkVideoFile, discardChallengeVideo, uploadChallengeVideo } from "@/app/lib/strengthClient";
import { fileHash, videoDHash } from "@/app/lib/mediaFingerprint";
import { MAX_VIDEO_MB } from "@/app/lib/strengthChallenges";
import { challengeToday, formatRunDay } from "@/app/lib/runningGoals";
import { BADGES, formatKg, formatLb, LIMITS, liftHistory, MIN_PR_KG, PR_POINTS, roundKg, toKg, VIDEO_MAX_SECONDS } from "@/app/lib/liftLog";

// The page for one Olympic Weightlifting lift + rep max (app/lib/liftLog.js): a personal challenge
// with no leaderboard. Joining opens the member's log: every lift they log, their PRs, a progress
// chart, badges, and this month's PR points (a PR on video earns them, once a month).

const MONTH_STATUS = {
  earned: (s) => `${s.points} pts earned for ${s.monthLabel}. Keep logging PRs; the next points come next month.`,
  pending: (s) => `${s.points} pts pending for ${s.monthLabel}: your PR video is waiting for review.`,
  none: (s) => `Hit a PR on video in ${s.monthLabel} to earn ${s.points} pts.`,
};

export default function LiftLogDetail({ challenge, openLog = false, preview = false }) {
  const router = useRouter();
  const { user } = useAuth();
  const { loaded, leaveChallenge, logTraining, deleteTrainingLog } = useChallenges();
  const [showLog, setShowLog] = useState(openLog);
  const [showJoin, setShowJoin] = useState(false);
  const [showLeave, setShowLeave] = useState(false);
  const [toast, setToast] = useState(null);
  const [videoUrl, setVideoUrl] = useState(null);
  const [status, setStatus] = useState(null);
  const logs = useMemo(() => challenge.myResult?.logs || [], [challenge.myResult?.logs]);
  const history = useMemo(() => liftHistory(logs), [logs]);
  const marks = new Map(history.entries.map((e) => [e.id, e]));

  const joined = Boolean(challenge.joined);
  useEffect(() => {
    if (!joined || preview) return;
    let live = true;
    fetchLiftStatus().then((s) => live && s.ok && setStatus(s));
    return () => {
      live = false;
    };
  }, [joined, preview, logs.length]);

  const showToast = (text) => {
    setToast(text);
    setTimeout(() => setToast(null), 3500);
  };

  const handleSave = async (body) => {
    const result = await logTraining(challenge.id, body);
    if (!result.ok) return result;
    setShowLog(false);
    const e = result.entry;
    const pts = result.prPoints;
    showToast(
      e?.baseline
        ? `Baseline set: ${formatKg(body.kg)}`
        : !e?.pr
          ? "Logged"
          : pts?.status === "earned"
            ? `New PR! ${pts.points} pts earned 🏆`
            : pts?.status === "pending"
              ? `New PR! ${pts.points} pts pending until your video is reviewed`
              : pts?.status === "already"
                ? "New PR! This month's PR points are already yours 🏆"
                : "New PR 🏆 Add a video next time to earn this month's points"
    );
    return result;
  };

  const handleDelete = async (log) => {
    if (!window.confirm(`Delete this log (${formatKg(log.value)})?${log.lift?.video ? " Its video is deleted too." : ""}`)) return;
    const result = await deleteTrainingLog(challenge.id, log.id);
    showToast(result.ok ? (result.takenBack?.length ? "Log deleted · that month's PR points were taken back" : "Log deleted") : result.error);
  };

  const watch = async (log, download = false) => {
    const result = await fetchLiftVideo({ challengeId: challenge.id, logId: log.id, download });
    if (!result.ok || !result.url) return showToast(result.error || "Couldn't open the video");
    if (download) window.location.assign(result.url);
    else setVideoUrl(result.url);
  };

  const handleLeave = async () => {
    const result = await leaveChallenge(challenge.id);
    if (!result.ok) return result.error;
    setShowLeave(false);
    showToast("You left this lift");
  };

  const earned = new Set(status?.badges || []);
  const rm = challenge.liftLog?.reps ? `${challenge.liftLog.reps}RM` : "";

  return (
    <div className={`flex flex-col bg-background ${preview ? "" : "min-h-screen"}`} data-testid="lift-log">
      <header className={`${preview ? "hidden" : "sticky top-0 z-30 flex"} items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur`}>
        <button onClick={() => router.back()} aria-label="Back" className="text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="truncate text-base font-bold text-foreground">{challenge.title}</h1>
      </header>

      <main className={`mx-auto w-full max-w-md flex-1 ${preview ? "pb-4" : "pb-32"}`}>
        <div className="px-4 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rival-red/10 px-3 py-1 text-meta font-semibold text-rival-red">
              <CategoryIcon category={challenge.category} size={15} />
              {challenge.category}
            </span>
            <span className="rounded-full bg-surface-raised px-3 py-1 text-meta font-semibold text-foreground-secondary">PR tracking</span>
          </div>
          <h2 className="mt-4 text-display text-foreground">{challenge.formatGroup?.movementName || challenge.title}</h2>
          <FormatPicker challenge={challenge} />
          <p className="mt-2 text-body text-muted">{challenge.summary}</p>
          <PersonalChallengeLabel className="mt-4" />

          {joined && (
            <div className="mt-6 space-y-4 rounded-2xl border border-border-subtle bg-surface p-4" data-testid="lift-progress">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-label uppercase text-muted-2">Your best {rm}</p>
                  <p className="mt-1 text-subheading text-foreground" data-testid="lift-best">
                    {history.best != null ? `${formatKg(history.best)} · ${formatLb(history.best)}` : "Not logged yet"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-label uppercase text-muted-2">PRs</p>
                  <p className="mt-1 text-subheading text-foreground">{history.prs}</p>
                </div>
              </div>
              {status && (
                <p
                  className={`rounded-xl px-3 py-2 text-meta font-semibold ${
                    status.monthStatus === "earned" ? "bg-emerald-500/10 text-emerald-300" : status.monthStatus === "pending" ? "bg-amber-500/10 text-amber-300" : "bg-background text-muted"
                  }`}
                  data-testid="lift-month-points"
                >
                  {MONTH_STATUS[status.monthStatus](status)}
                </p>
              )}
              {history.entries.length >= 2 && <ProgressChart entries={history.entries} />}
              {logs.length > 0 && (
                <ul className="divide-y divide-border-subtle border-t border-border-subtle" data-testid="lift-history" aria-label="Your lift history">
                  {logs.map((log) => {
                    const mark = marks.get(log.id);
                    const v = log.lift?.video;
                    return (
                      <li key={log.id} className="flex items-center gap-3 py-2.5">
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 text-body font-semibold text-foreground">
                            {formatKg(log.value)}
                            {log.lift?.entered?.unit === "lb" && <span className="text-meta font-normal text-muted-2">({log.lift.entered.weight} lb)</span>}
                            {mark?.pr && <span className="rounded-full bg-rival-red px-2 py-0.5 text-label text-white">PR</span>}
                            {mark?.baseline && <span className="rounded-full bg-surface-raised px-2 py-0.5 text-label text-muted">Baseline</span>}
                            {log.lift?.rejected && <span className="rounded-full bg-rival-red/10 px-2 py-0.5 text-label text-rival-red">Video rejected</span>}
                          </span>
                          <span className="block text-meta text-muted-2">
                            {formatRunDay(log.date)}
                            {log.lift?.bodyweightKg ? ` · ${formatKg(log.lift.bodyweightKg)} bodyweight` : ""}
                            {v ? (v.expired ? " · video deleted" : v.reviewStatus === "approved" ? " · video approved" : v.reviewStatus === "rejected" ? "" : " · video") : ""}
                          </span>
                        </span>
                        {v && !v.expired && (
                          <button type="button" onClick={() => watch(log)} className="min-h-8 rounded-full px-2 text-label text-foreground-secondary hover:bg-surface-raised" aria-label="Watch the video">
                            ▶
                          </button>
                        )}
                        {v && !v.expired && v.deleteAfter && (
                          <button type="button" onClick={() => watch(log, true)} className="min-h-8 rounded-full px-2 text-label text-foreground-secondary hover:bg-surface-raised">
                            Download
                          </button>
                        )}
                        {!preview && (
                          <button
                            type="button"
                            onClick={() => handleDelete(log)}
                            className="min-h-8 rounded-full px-2 text-label text-muted-2 hover:bg-rival-red/10 hover:text-rival-red"
                          >
                            Delete
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <dl className="mt-6 grid grid-cols-2 gap-3">
            <Fact label="Goal" value={challenge.goal} accent />
            <Fact label="Reward" value="PR badges" sub={`${PR_POINTS} pts a month for a PR on video`} />
            <Fact label="Leaderboard" value="None" sub="Your PRs are yours" />
            <Fact label="Joined" value={challenge.participants.toLocaleString()} />
          </dl>
        </div>

        <div className="mt-10 space-y-10 px-4">
          <GuideVideo url={guideVideoFor(challenge)} />
          <Section title="Safety">
            <p className="flex items-start gap-2 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-amber-200" data-testid="safety-note">
              <AlertIcon size={14} className="mt-1 text-amber-400" />
              {challenge.safetyNote}
            </p>
          </Section>

          <Section title="The Challenge">
            <p>{challenge.description}</p>
          </Section>

          <Section title="How It Works">
            <ol className="space-y-4">
              {challenge.howTo.map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rival-red/10 text-meta font-bold text-rival-red">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Section>

          {challenge.settingsKey && (
            <Section title="Movement Standard">
              <MovementStandard challenge={challenge} />
            </Section>
          )}

          <Section title="PR Video Rules">
            <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
              {challenge.standard.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </Section>

          <Section title="Badges">
            <ul className="flex flex-wrap gap-2" data-testid="lift-badges">
              {BADGES.map((b) => (
                <li
                  key={b.key}
                  title={b.detail}
                  className={`rounded-full px-3 py-1 text-meta font-semibold ${earned.has(b.key) ? "bg-rival-red text-white" : "bg-surface-raised text-muted-2"}`}
                >
                  {earned.has(b.key) ? "🏅 " : ""}
                  {b.title}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-meta text-muted-2">Counted across all your lifts. The bodyweight badges use the bodyweight you log with the lift.</p>
          </Section>

          <Section title="How to earn points">
            <p className="rounded-2xl border border-border-subtle bg-surface px-4 py-3 text-foreground-secondary">
              {PR_POINTS} pts once per calendar month (Central time) when you hit at least one PR on video, in any lift. A PR beats your best by at least {MIN_PR_KG} kg; your first log of a lift is your baseline. PRs without a video are saved but earn no points.
            </p>
          </Section>

          <Section title="Rules">
            <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
              {challenge.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </Section>
        </div>

        {joined && !preview && (
          <div className="mt-10 flex justify-center px-4">
            <button onClick={() => setShowLeave(true)} className="min-h-11 rounded-full px-4 text-meta font-semibold text-muted-2 underline-offset-4 hover:text-rival-red hover:underline">
              Leave this lift
            </button>
          </div>
        )}
        {!preview && <ChallengeStartLine challenge={challenge} />}
      </main>

      {toast && (
        <div role="status" className="fixed bottom-28 left-1/2 z-40 w-max max-w-[90vw] -translate-x-1/2 rounded-full bg-rival-red px-5 py-2.5 text-center text-meta font-semibold text-white shadow-lg">
          <span className="flex items-center gap-1.5">
            {toast} <CheckIcon size={12} />
          </span>
        </div>
      )}

      <div className={`${preview ? "sticky" : "fixed inset-x-0"} bottom-0 z-30 mx-auto w-full max-w-md border-t border-border-subtle bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur`}>
        {preview ? (
          <button type="button" disabled className="btn btn-primary w-full">
            Join
          </button>
        ) : !loaded ? (
          <div className="h-12" />
        ) : joined ? (
          <div className="flex items-center gap-3">
            <span className="btn btn-accent-outline pointer-events-none px-4">
              <CheckIcon size={16} /> Joined
            </span>
            <button onClick={() => setShowLog(true)} disabled={challenge.paused} className="btn btn-primary flex-1">
              Log Lift
            </button>
          </div>
        ) : (
          <button
            onClick={() => (user ? setShowJoin(true) : router.push("/login"))}
            disabled={!challenge.joinable || challenge.paused}
            className="btn btn-primary w-full"
          >
            {!user ? "Sign In to Join" : challenge.paused ? "Paused" : "Join and start logging"}
          </button>
        )}
      </div>

      {showLog && joined && !preview && <LiftLogModal challenge={challenge} best={history.best} onClose={() => setShowLog(false)} onSave={handleSave} />}
      {showJoin && !joined && (
        <JoinWelcomeSheet
          challenge={challenge}
          onClose={() => setShowJoin(false)}
          onJoined={() => {
            setShowJoin(false);
            setShowLog(true);
          }}
        />
      )}
      {showLeave && <LeaveModal onCancel={() => setShowLeave(false)} onLeave={handleLeave} />}
      {videoUrl && <VideoLightbox url={videoUrl} onClose={() => setVideoUrl(null)} />}
    </div>
  );
}

// The member's lifts over time: one line, PRs as filled dots (with "PR" in the hover note and in
// the history list below, so it's never color alone). The history list is the table view.
function ProgressChart({ entries }) {
  const [hover, setHover] = useState(null);
  const W = 320;
  const H = 140;
  const pad = { l: 34, r: 10, t: 12, b: 22 };
  const values = entries.map((e) => e.value);
  const lo = Math.floor(Math.min(...values) * 0.95);
  const hi = Math.ceil(Math.max(...values) * 1.02);
  const x = (i) => pad.l + (entries.length === 1 ? 0 : (i / (entries.length - 1)) * (W - pad.l - pad.r));
  const y = (v) => pad.t + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - pad.t - pad.b);
  const path = entries.map((e, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(e.value).toFixed(1)}`).join(" ");
  const h = hover != null ? entries[hover] : null;
  return (
    <figure className="relative" data-testid="lift-chart">
      <figcaption className="text-label uppercase text-muted-2">Progress (kg)</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full text-rival-red" role="img" aria-label={`Lift progress: ${entries.map((e) => `${formatKg(e.value)} on ${e.date}`).join(", ")}`}>
        {[lo, Math.round((lo + hi) / 2), hi].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="stroke-border-subtle" strokeWidth="1" />
            <text x={pad.l - 6} y={y(v) + 3} textAnchor="end" className="fill-muted-2" fontSize="9">
              {v}
            </text>
          </g>
        ))}
        <text x={pad.l} y={H - 6} className="fill-muted-2" fontSize="9">
          {formatRunDay(entries[0].date)}
        </text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" className="fill-muted-2" fontSize="9">
          {formatRunDay(entries[entries.length - 1].date)}
        </text>
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {entries.map((e, i) => (
          <g key={e.id} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
            <circle cx={x(i)} cy={y(e.value)} r="12" fill="transparent" />
            <circle cx={x(i)} cy={y(e.value)} r="4.5" className={e.pr ? "fill-rival-red stroke-background" : "fill-background"} stroke={e.pr ? undefined : "currentColor"} strokeWidth="2" />
          </g>
        ))}
      </svg>
      {h && (
        <p className="pointer-events-none absolute right-0 top-0 rounded-lg border border-border-subtle bg-background px-2 py-1 text-meta text-foreground" role="status">
          {formatKg(h.value)} · {formatRunDay(h.date)}
          {h.pr ? " · PR" : h.baseline ? " · baseline" : ""}
        </p>
      )}
    </figure>
  );
}

function UnitToggle({ value, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 overflow-hidden rounded-xl border border-border-subtle">
      {["kg", "lb"].map((u) => (
        <button
          key={u}
          type="button"
          role="radio"
          aria-checked={value === u}
          onClick={() => onChange(u)}
          className={`min-h-11 px-3 text-meta font-semibold ${value === u ? "bg-rival-red text-white" : "bg-background text-muted"}`}
        >
          {u}
        </button>
      ))}
    </div>
  );
}

const inputClass =
  "w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";
const NUMBER = /^\d+(\.\d{1,2})?$/;

function LiftLogModal({ challenge, best, onClose, onSave }) {
  const { user } = useAuth();
  const today = challengeToday();
  const [weight, setWeight] = useState("");
  const [unit, setUnit] = useState("kg");
  const [date, setDate] = useState(today);
  const [bodyweight, setBodyweight] = useState("");
  const [bodyweightUnit, setBodyweightUnit] = useState("kg");
  const [withVideo, setWithVideo] = useState(false);
  const [file, setFile] = useState(null);
  const [seconds, setSeconds] = useState(null);
  const [media, setMedia] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [stage, setStage] = useState("form");
  const [pct, setPct] = useState(0);
  const [error, setError] = useState(null);
  const proofCode = useProofCode(challenge.id, withVideo);

  const kg = NUMBER.test(weight.trim()) ? roundKg(toKg(Number(weight), unit)) : null;
  const weightOk = kg != null && kg >= LIMITS.minKg && kg <= LIMITS.maxKg;
  const bwKg = NUMBER.test(bodyweight.trim()) ? roundKg(toKg(Number(bodyweight), bodyweightUnit)) : null;
  const bwOk = bodyweight.trim() === "" || (bwKg != null && bwKg >= LIMITS.minBodyweightKg && bwKg <= LIMITS.maxBodyweightKg);
  const videoOk = !withVideo || (file && media?.file === file && agreed && codeReady(proofCode, true));
  const canSave = weightOk && bwOk && Boolean(date) && date <= today && videoOk && stage === "form";
  const prLine =
    best == null
      ? "Your first log is your baseline."
      : kg == null
        ? `Your best: ${formatKg(best)}. A PR is ${formatKg(best + MIN_PR_KG)} or more.`
        : kg >= best + MIN_PR_KG
          ? `That's a PR (best ${formatKg(best)}).${withVideo ? "" : ` Add a video to earn this month's ${PR_POINTS} pts.`}`
          : `Not a PR: your best is ${formatKg(best)}.`;

  const pick = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setFileError(null);
    const check = await checkVideoFile(picked, VIDEO_MAX_SECONDS);
    if (check.error) return setFileError(check.error);
    setFile(picked);
    setSeconds(check.seconds);
    setMedia(null);
    Promise.all([fileHash(picked).catch(() => null), videoDHash(picked).catch(() => null)]).then(([hash, dhash]) =>
      setMedia({ videoFileHash: hash || undefined, videoDHash: dhash || undefined, file: picked })
    );
  };

  const save = async (e) => {
    e.preventDefault();
    if (!canSave || !user) return;
    setError(null);
    let upload = null;
    if (withVideo) {
      setStage("compressing");
      upload = await uploadChallengeVideo(user.id, challenge.id, file, {
        onStage: (s, p) => {
          setStage(s);
          if (s === "compressing") setPct(Math.round((p || 0) * 100));
        },
      });
      if (upload.error) {
        setError(upload.error);
        setStage("form");
        return;
      }
    }
    setStage("saving");
    const result = await onSave({
      kg,
      weight: Number(weight),
      unit,
      date,
      ...(bodyweight.trim() ? { bodyweight: Number(bodyweight), bodyweightUnit } : {}),
      ...(upload
        ? { videoPath: upload.path, videoSeconds: seconds, proofCode: proofCode.code, media: { videoFileHash: media.videoFileHash, videoDHash: media.videoDHash } }
        : {}),
    });
    if (!result.ok) {
      if (upload) discardChallengeVideo(upload.path);
      setError(result.error || "Couldn't save. Try again.");
      setStage("form");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Log a lift" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 sm:rounded-2xl" data-testid="lift-log-form">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Log Lift · {challenge.title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            ✕
          </button>
        </div>

        <p className="flex items-start gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-meta text-amber-200" data-testid="safety-note">
          <AlertIcon size={12} className="mt-px text-amber-400" />
          {challenge.safetyNote}
        </p>

        <div>
          <label className="text-xs font-medium text-muted" htmlFor="lift-weight">
            Weight lifted ({challenge.liftLog?.reps}RM)
          </label>
          <div className="mt-1.5 flex gap-2">
            <input id="lift-weight" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="e.g. 80" className={inputClass} />
            <UnitToggle value={unit} onChange={setUnit} label="Weight unit" />
          </div>
          <p className="mt-1 text-meta text-muted-2" data-testid="pr-line">
            {kg != null && unit === "lb" ? `${formatKg(kg)} · ` : ""}
            {prLine}
          </p>
        </div>

        <div>
          <label className="text-xs font-medium text-muted" htmlFor="lift-date">
            Day you lifted
          </label>
          <input id="lift-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={`${inputClass} mt-1.5`} />
        </div>

        <div>
          <label className="text-xs font-medium text-muted" htmlFor="lift-bodyweight">
            Your bodyweight <span className="text-muted-3">(optional, for the bodyweight badges)</span>
          </label>
          <div className="mt-1.5 flex gap-2">
            <input id="lift-bodyweight" inputMode="decimal" value={bodyweight} onChange={(e) => setBodyweight(e.target.value)} placeholder="e.g. 75" className={inputClass} />
            <UnitToggle value={bodyweightUnit} onChange={setBodyweightUnit} label="Bodyweight unit" />
          </div>
        </div>

        <label className="flex items-start gap-2 rounded-xl border border-border-subtle bg-background p-3 text-meta text-foreground-secondary">
          <input type="checkbox" checked={withVideo} onChange={(e) => setWithVideo(e.target.checked)} className="mt-0.5 accent-rival-red" data-testid="with-video" />
          <span>
            Add a PR video <span className="text-muted-2">(optional · needed for this month&apos;s {PR_POINTS} pts · a lift from today or yesterday)</span>
          </span>
        </label>

        {withVideo && (
          <div className="space-y-3">
            <ul className="list-disc space-y-1 rounded-xl border border-border-subtle bg-background p-3 pl-8 text-meta text-muted">
              {challenge.standard.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <ProofCodeCard proofCode={proofCode} use="video" />
            <div>
              <input type="file" accept="video/mp4,video/quicktime,video/webm" id="lift-video" className="hidden" onChange={pick} />
              <label
                htmlFor="lift-video"
                className="flex h-16 w-full cursor-pointer items-center justify-center rounded-xl border border-dashed border-border-subtle bg-background text-label uppercase text-muted-2 hover:border-border-strong"
              >
                {file ? `Video · ${Math.round(seconds)} sec · change` : `Add video (up to ${VIDEO_MAX_SECONDS} sec, ${MAX_VIDEO_MB} MB)`}
              </label>
              {fileError && <p className="mt-1 text-xs text-rival-red">{fileError}</p>}
            </div>
            <label className="flex items-start gap-2 text-meta text-muted">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 accent-rival-red" />
              My video shows the plates at the start, the full lift, and my code at the end, and the weight is accurate.
            </label>
            <p className="text-meta text-muted-2">Videos used before are flagged for review. PR videos can be reviewed or disputed, and are deleted 30 days after they&apos;re final.</p>
          </div>
        )}

        {error && <p className="text-center text-xs text-rival-red">{error}</p>}
        <button type="submit" disabled={!canSave} className="btn btn-primary w-full">
          {stage === "compressing" ? `Compressing video… ${pct}%` : stage === "uploading" ? "Uploading video…" : stage === "saving" ? "Saving…" : "Save Lift"}
        </button>
      </form>
    </div>
  );
}
