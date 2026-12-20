"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { useAuth } from "@/app/lib/AuthContext";
import { authFetch } from "@/app/lib/authFetch";
import { supabase } from "@/app/lib/supabase";
import CategoryIcon, { CheckIcon } from "@/app/components/CategoryIcon";
import PhotoLightbox from "@/app/components/PhotoLightbox";
import JoinWelcomeSheet from "@/app/components/JoinWelcomeSheet";
import { ChallengeStartLine } from "@/app/components/KairosChallengeLines";
import { VideoLightbox } from "@/app/components/strength/CompetitiveSubmitModal";
import { BackIcon, CloseIcon, Fact, LeaveModal, PersonalChallengeLabel, Section } from "@/app/components/strength/TrainingChallengeDetail";
import { MAX_PHOTO_BYTES, readPhoto } from "@/app/lib/readPhoto";
import { formatRunDay } from "@/app/lib/runningGoals";
import { VIDEO_BUCKET } from "@/app/lib/strengthChallenges";
import { checkVideoFile, discardChallengeVideo, uploadChallengeVideo } from "@/app/lib/strengthClient";
import {
  BACKFILL_DAYS,
  FINISH_LINE,
  MAX_PASSES,
  MAX_SET,
  MILESTONES,
  PASS_EVERY_DAYS,
  REMINDER_HOUR,
  STRICT_MODE,
  TOTAL_DAYS,
  addDays,
  centralToday,
  versionFor,
} from "@/app/lib/hundredDays";

// "100 Push-Ups a Day for 100 Days" (app/lib/hundredDays.js): a personal Strength challenge with a
// rolling start. Members log sets through the day toward their version's daily goal; the ring
// shows the day of their 100. Badges at Day 7, 30, 50 and 100, rest passes, and an opt-in wall
// of finishers. No points and no leaderboard.

const hourLabel = (h) => `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`;

// "Day X of 100" ring.
function ProgressRing({ daysDone, day, completed }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const filled = Math.min(1, daysDone / TOTAL_DAYS);
  return (
    <div className="relative h-36 w-36 shrink-0" role="img" aria-label={completed ? "100 of 100 days done" : `Day ${day} of ${TOTAL_DAYS}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" className="stroke-surface-raised" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - filled)}
          className={completed ? "stroke-emerald-500" : "stroke-rival-red"}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center" data-testid="hundred-day">
        <span className="text-label uppercase text-muted-2">Day</span>
        <span className="text-display leading-none text-foreground">{completed ? TOTAL_DAYS : day}</span>
        <span className="text-meta text-muted-2">of {TOTAL_DAYS}</span>
      </div>
    </div>
  );
}

function Milestones({ reached }) {
  return (
    <ul className="mt-4 grid grid-cols-4 gap-2" data-testid="hundred-milestones">
      {MILESTONES.map((m) => {
        const on = reached.includes(m);
        return (
          <li
            key={m}
            className={`rounded-xl border px-2 py-2 text-center ${on ? "border-amber-400/50 bg-amber-400/10 text-amber-300" : "border-border-subtle bg-background text-muted-3"}`}
            aria-label={`Day ${m} badge ${on ? "earned" : "not yet"}`}
          >
            <span className="block text-base" aria-hidden>
              {on ? (m === TOTAL_DAYS ? "🏆" : "🔥") : "🔒"}
            </span>
            <span className="block text-label font-bold">Day {m}</span>
          </li>
        );
      })}
    </ul>
  );
}

// Log a set: reps, today or yesterday, and an optional photo or video.
function LogSetModal({ challenge, progress, onClose, onSave }) {
  const { user } = useAuth();
  const [today] = useState(() => centralToday());
  const yesterday = addDays(today, -BACKFILL_DAYS);
  const canYesterday = yesterday >= (challenge.myResult?.rollingStart || today);
  const [value, setValue] = useState("");
  const [date, setDate] = useState(today);
  const [proof, setProof] = useState("none"); // "none" | "photo" | "video"
  const [photoUrl, setPhotoUrl] = useState(null);
  const [video, setVideo] = useState(null); // { file, seconds }
  const [fileError, setFileError] = useState(null);
  const [status, setStatus] = useState("form");
  const [error, setError] = useState(null);
  const reps = /^\d+$/.test(value.trim()) ? Number(value) : null;
  const left = Math.max(0, progress.goal - progress.todayTotal);
  const canSave = reps != null && reps > 0 && reps <= MAX_SET && status === "form" && (proof !== "photo" || photoUrl) && (proof !== "video" || video);

  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_PHOTO_BYTES) return setFileError("That image is too large.");
    setFileError(null);
    readPhoto(file)
      .then(setPhotoUrl)
      .catch(() => setFileError("Couldn't read that image. Try another one."));
  };
  const pickVideo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    const checked = await checkVideoFile(file);
    if (checked.error) return setFileError(checked.error);
    setVideo({ file, seconds: checked.seconds });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    setError(null);
    let videoFields = {};
    if (proof === "video" && video) {
      setStatus("uploading");
      const upload = await uploadChallengeVideo(user.id, challenge.id, video.file);
      if (upload.error) {
        setStatus("form");
        return setError(upload.error);
      }
      videoFields = { videoPath: upload.path, videoSeconds: video.seconds };
    }
    setStatus("saving");
    const message = await onSave({ value: reps, date, ...(proof === "photo" ? { photoUrl } : {}), ...videoFields });
    if (message) {
      if (videoFields.videoPath) discardChallengeVideo(videoFields.videoPath);
      setStatus("form");
      setError(message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="log-set-title" onClick={onClose}>
      <form onSubmit={submit} className="max-h-[90vh] w-full max-w-sm space-y-4 overflow-y-auto rounded-2xl border border-border-subtle bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 id="log-set-title" className="text-base font-bold text-foreground">
            Log a Set
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            <CloseIcon />
          </button>
        </div>
        <p className="-mt-2 text-meta text-muted-2">
          Today: {progress.todayTotal}/{progress.goal}
          {left > 0 ? ` · ${left} to go` : " · goal reached"}
        </p>

        {canYesterday && (
          <div className="flex gap-2" role="radiogroup" aria-label="Day">
            {[
              [today, "Today"],
              [yesterday, "Yesterday"],
            ].map(([d, label]) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={date === d}
                onClick={() => setDate(d)}
                className={`flex-1 rounded-full px-3 py-1.5 text-meta font-bold ${date === d ? "bg-foreground text-background" : "bg-surface-raised text-muted"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <label className="block">
          <span className="text-xs font-medium text-muted">Push-ups in this set</span>
          <input
            inputMode="numeric"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. 25"
            className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-lg font-bold text-foreground focus:border-rival-red focus:outline-none"
          />
        </label>
        <div className="flex gap-2">
          {[10, 20, 25, ...(left > 0 && ![10, 20, 25].includes(left) && left <= MAX_SET ? [left] : [])].map((n) => (
            <button key={n} type="button" onClick={() => setValue(String(n))} className="rounded-full bg-surface-raised px-3 py-1.5 text-meta font-semibold text-foreground-secondary">
              {n === left ? `${n} (finish)` : n}
            </button>
          ))}
        </div>

        <fieldset>
          <legend className="text-xs font-medium text-muted">Proof (optional)</legend>
          <div className="mt-2 flex gap-2">
            {[
              ["none", "None"],
              ["photo", "Photo"],
              ["video", "Video"],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={proof === k}
                onClick={() => {
                  setProof(k);
                  setFileError(null);
                }}
                className={`flex-1 rounded-full px-3 py-1.5 text-meta font-bold ${proof === k ? "bg-foreground text-background" : "bg-surface-raised text-muted"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {proof === "photo" && (
            <input type="file" accept="image/*" onChange={pickPhoto} aria-label="Photo" className="mt-2 block w-full text-meta text-muted" />
          )}
          {proof === "video" && (
            <input type="file" accept="video/mp4,video/quicktime,video/webm" onChange={pickVideo} aria-label="Video" className="mt-2 block w-full text-meta text-muted" />
          )}
          {proof === "photo" && photoUrl && <p className="mt-1 text-meta text-emerald-400">Photo ready.</p>}
          {proof === "video" && video && <p className="mt-1 text-meta text-emerald-400">Video ready ({Math.round(video.seconds)} s).</p>}
          {fileError && <p className="mt-1 text-meta text-rival-red">{fileError}</p>}
        </fieldset>

        {error && <p className="text-center text-meta text-rival-red">{error}</p>}
        <button type="submit" disabled={!canSave} className="btn btn-primary w-full">
          {status === "uploading" ? "Uploading video…" : status === "saving" ? "Saving…" : "Log Set"}
        </button>
      </form>
    </div>
  );
}

// Members who finished and chose to be listed.
function CommunityWall({ challenge, joined }) {
  const { user } = useAuth();
  const { setWallOptIn } = useChallenges();
  const [wall, setWall] = useState({ finishers: [], loading: true });
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  // Shown straight away while it saves; back to the saved value if saving fails.
  const [pending, setPending] = useState(null);
  const saved = Boolean(challenge.myResult?.wallOptIn);
  const optIn = pending ?? saved;

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch(`/api/challenges/${challenge.id}/wall`)
      .then((r) => r.json())
      .then((d) => !cancelled && setWall({ finishers: d.finishers || [], loading: false }))
      .catch(() => !cancelled && setWall({ finishers: [], loading: false }));
    return () => {
      cancelled = true;
    };
  }, [user, challenge.id, reload]);

  const toggle = async () => {
    const next = !optIn;
    setPending(next);
    setBusy(true);
    await setWallOptIn(challenge.id, next);
    setBusy(false);
    setPending(null);
    setReload((n) => n + 1);
  };

  return (
    <div data-testid="hundred-wall">
      {joined && (
        <label className="mb-3 flex items-start gap-2 text-meta text-foreground-secondary">
          <input type="checkbox" checked={optIn} disabled={busy} onChange={toggle} className="mt-0.5" />
          <span>Show my name on the wall when I finish (you can change this any time).</span>
        </label>
      )}
      {!user ? (
        <p className="text-meta text-muted-2">Sign in to see who&apos;s finished.</p>
      ) : wall.loading ? (
        <p className="text-meta text-muted-2">Loading…</p>
      ) : wall.finishers.length === 0 ? (
        <p className="text-meta text-muted-2">No one on the wall yet. Be the first.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2">
          {wall.finishers.map((f, i) => (
            <li key={`${f.initials}-${f.finishedOn}-${i}`} className="flex items-center gap-2 rounded-xl border border-border-subtle bg-surface p-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-meta font-bold text-amber-300">{f.initials}</span>
              <span className="min-w-0">
                <span className="block truncate text-meta font-semibold text-foreground">
                  {f.name}
                  {f.isSelf ? " (you)" : ""}
                </span>
                <span className="block text-label text-muted-2">
                  {f.version} · {f.finishedOn ? formatRunDay(f.finishedOn) : ""}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function HundredDaysDetail({ challenge, openLog = false, preview = false }) {
  const router = useRouter();
  const { user } = useAuth();
  const { loaded, leaveChallenge, logTraining, deleteTrainingLog } = useChallenges();
  const [showLog, setShowLog] = useState(openLog);
  const [showLeave, setShowLeave] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState(null);
  const [videoUrl, setVideoUrl] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (text, ms = 2500) => {
    setToast(text);
    setTimeout(() => setToast(null), ms);
  };

  const mine = challenge.myResult;
  const progress = challenge.trainingProgress?.hundred || null;
  const version = versionFor(mine?.version);
  // The last 30 days' sets (older ones are kept as daily totals); today's and yesterday's can be deleted.
  const recentLogs = (mine?.logs || []).slice(0, 60);
  const [today] = useState(() => centralToday());
  const editableFrom = addDays(today, -BACKFILL_DAYS);

  const handleJoin = () => {
    if (preview) return;
    if (!user) return router.push("/login");
    setShowJoin(true);
  };

  const handleSave = async (entry) => {
    const result = await logTraining(challenge.id, entry);
    if (!result.ok) return result.error;
    setShowLog(false);
    if (result.completed) showToast("Day 100 · You showed up. Moment taken. 🏆", 6000);
    else if (result.milestones?.length) showToast(`Day ${result.milestones[result.milestones.length - 1]} badge earned 🔥`, 5000);
    else showToast("Set logged");
  };

  const handleDelete = async (log) => {
    if (!window.confirm(`Delete this set (${log.value} push-ups)?`)) return;
    const result = await deleteTrainingLog(challenge.id, log.id);
    showToast(result.ok ? "Set deleted" : result.error);
  };

  const openVideo = async (path) => {
    const { data } = await supabase.storage.from(VIDEO_BUCKET).createSignedUrl(path, 60 * 60);
    if (data?.signedUrl) setVideoUrl(data.signedUrl);
    else showToast("Couldn't open that video.");
  };

  const handleLeave = async () => {
    const result = await leaveChallenge(challenge.id);
    if (!result.ok) return result.error;
    setShowLeave(false);
    showToast("You left this challenge");
  };

  const passRule = STRICT_MODE
    ? "Strict mode: no rest passes. Miss a day and your streak goes back to Day 1."
    : `You earn 1 rest pass for every ${PASS_EVERY_DAYS} days you complete (up to ${MAX_PASSES}). A missed day uses one automatically and still counts toward your 100. With none left, your streak goes back to Day 1 (and your passes with it).`;

  return (
    <div className={`flex flex-col bg-background ${preview ? "" : "min-h-screen"}`}>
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
            <span className="rounded-full bg-surface-raised px-3 py-1 text-meta font-semibold text-foreground-secondary">Training</span>
            {version && <span className="rounded-full bg-surface-raised px-3 py-1 text-meta font-semibold text-foreground-secondary">{version.label}</span>}
          </div>
          <h2 className="mt-4 text-display text-foreground">{challenge.title}</h2>
          <p className="mt-2 text-body text-muted">{challenge.summary}</p>
          <PersonalChallengeLabel className="mt-4" />
          {challenge.paused && (
            <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-meta font-semibold text-amber-400">This challenge is paused. Joining and logging are on hold for now.</p>
          )}

          {challenge.joined && progress && (
            <div className="mt-6 rounded-2xl border border-border-subtle bg-surface p-4" data-testid="hundred-progress">
              <div className="flex items-center gap-4">
                <ProgressRing daysDone={progress.daysDone} day={progress.day} completed={progress.completed} />
                <div className="min-w-0 space-y-1">
                  {progress.completed ? (
                    <>
                      <p className="text-subheading text-emerald-400">100 days done</p>
                      <p className="text-meta text-foreground-secondary">{FINISH_LINE}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-label uppercase text-muted-2">Today</p>
                      <p className={`text-display leading-none ${progress.todayDone ? "text-emerald-400" : "text-foreground"}`} data-testid="hundred-today">
                        {progress.todayTotal}/{progress.goal}
                      </p>
                      <p className="text-meta text-muted-2">{progress.todayDone ? "Today's goal done ✓" : `${progress.goal - progress.todayTotal} to go`}</p>
                    </>
                  )}
                  {!STRICT_MODE && !progress.completed && (
                    <p className="text-meta text-foreground-secondary" data-testid="hundred-passes">
                      Rest passes: {progress.passes.left} left
                      {progress.passes.used ? ` · ${progress.passes.used} used` : ""}
                    </p>
                  )}
                  <p className="text-label text-muted-3">{version?.detail}</p>
                </div>
              </div>
              {progress.resets > 0 && !progress.completed && (
                <p className="mt-3 rounded-xl bg-surface-raised px-3 py-2 text-meta text-muted">
                  Your streak restarted on {formatRunDay(progress.runStart)}. Best so far: Day {progress.bestDay}.
                </p>
              )}
              {progress.restDays.length > 0 && !progress.completed && (
                <p className="mt-2 text-label text-muted-2">Rest days used: {progress.restDays.map((d) => formatRunDay(d)).join(", ")}</p>
              )}
              <Milestones reached={progress.milestones} />

              {recentLogs.length > 0 && (
                <ul className="mt-4 divide-y divide-border-subtle border-t border-border-subtle" data-testid="hundred-logs">
                  {recentLogs.map((log) => (
                    <li key={log.id} className="flex items-center gap-3 py-2.5">
                      {log.photoUrl && (
                        <button type="button" onClick={() => setLightboxUrl(log.photoUrl)} className="shrink-0 overflow-hidden rounded-md border border-border-subtle" aria-label="View photo">
                          {/* eslint-disable-next-line @next/next/no-img-element -- runtime user upload served by /api/challenges/photo */}
                          <img src={log.photoUrl} alt="" loading="lazy" className="h-9 w-9 object-cover" />
                        </button>
                      )}
                      {log.videoPath && (
                        <button type="button" onClick={() => openVideo(log.videoPath)} className="shrink-0 rounded-md border border-border-subtle px-2 py-1 text-label text-muted" aria-label="Watch video">
                          ▶ Video
                        </button>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold text-foreground">{log.value} push-ups</span>
                        <span className="block text-meta text-muted-2">{formatRunDay(log.date)}</span>
                      </span>
                      {log.date >= editableFrom && (
                        <button type="button" onClick={() => handleDelete(log)} className="min-h-8 rounded-full px-2 text-label text-muted-2 hover:bg-rival-red/10 hover:text-rival-red">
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
            <Fact label="Starts" value="The day you join" sub="Join any time" accent />
            <Fact label="Goal" value="100 days in a row" sub="Your daily goal each day" />
            <Fact label="Reward" value="Badges" sub="Day 7, 30, 50 and 100" />
            <Fact label="Joined" value={challenge.participants.toLocaleString()} />
          </dl>
        </div>

        <div className="mt-10 space-y-10 px-4">
          <Section title="Versions">
            <ul className="space-y-2">
              {["standard", "scaled", "half"].map((k) => {
                const v = versionFor(k);
                return (
                  <li key={k} className="flex justify-between rounded-xl border border-border-subtle bg-surface px-3 py-2">
                    <span className="font-semibold text-foreground">{v.label}</span>
                    <span>{v.detail}</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-meta text-muted-2">Pick one when you join. Your badges show it. You can change it until you log your first set.</p>
          </Section>

          <Section title="How It Works">
            <ol className="space-y-4">
              {[
                "Join and pick your version. Day 1 is the day you join (Central time).",
                "Split your reps through the day. Tap Log a Set after each one; they add up toward today's goal.",
                "Hit your goal before midnight, Central. Then do it again tomorrow, for 100 days.",
                passRule,
              ].map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rival-red/10 text-meta font-bold text-rival-red">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </Section>

          <Section title="Safety">
            <p className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-amber-300">{challenge.safetyTip}</p>
          </Section>

          {challenge.standard?.length > 0 && (
            <Section title="Push-Up Standard">
              <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
                {challenge.standard.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
                <li>Scaled: knee push-ups, or hands on a bench, box or wall. Same depth and lockout.</li>
              </ul>
            </Section>
          )}

          <Section title="Rules">
            <ul className="list-disc space-y-2 pl-5 marker:text-muted-3">
              <li>Days run midnight to midnight, Central time. Log today&apos;s sets, or yesterday&apos;s until the end of today.</li>
              <li>A day counts once its sets reach your daily goal.</li>
              <li>Photo or video proof is optional. Sets and proof older than 30 days are kept only as daily totals.</li>
              <li>Badges at Day 7, 30, 50 and 100. This is a personal challenge: no points and no ranking.</li>
              <li>If you haven&apos;t hit today&apos;s goal by {hourLabel(REMINDER_HOUR)} Central, you&apos;ll get a reminder (Settings → Notifications → daily challenge reminders).</li>
            </ul>
          </Section>

          <Section title="100 Days Wall">
            <CommunityWall challenge={challenge} joined={challenge.joined} />
          </Section>
        </div>

        {challenge.joined && !progress?.completed && (
          <div className="mt-10 flex justify-center px-4">
            <button onClick={() => setShowLeave(true)} className="min-h-11 rounded-full px-4 text-meta font-semibold text-muted-2 underline-offset-4 hover:text-rival-red hover:underline">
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

      <div className={`${preview ? "sticky" : "fixed inset-x-0"} bottom-0 z-30 mx-auto w-full max-w-md border-t border-border-subtle bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur`}>
        {preview ? (
          <button type="button" disabled className="btn btn-primary w-full">
            Join Challenge
          </button>
        ) : !loaded ? (
          <div className="h-12" />
        ) : challenge.joined ? (
          <div className="flex items-center gap-3">
            <span className="btn btn-accent-outline pointer-events-none px-4">
              <CheckIcon size={16} /> Joined
            </span>
            {progress?.completed ? (
              <span className="btn btn-secondary pointer-events-none flex-1 text-emerald-400">Completed 🏆</span>
            ) : (
              <button onClick={() => setShowLog(true)} disabled={!challenge.open || challenge.paused} className="btn btn-primary flex-1">
                Log a Set
              </button>
            )}
          </div>
        ) : (
          <button onClick={handleJoin} disabled={!challenge.joinable || challenge.paused} className="btn btn-primary w-full">
            {!user ? "Sign In to Join" : challenge.paused ? "Paused" : "Join Challenge"}
          </button>
        )}
      </div>

      {showLog && challenge.joined && progress && !progress.completed && !preview && (
        <LogSetModal challenge={challenge} progress={progress} onClose={() => setShowLog(false)} onSave={handleSave} />
      )}
      {showJoin && !challenge.joined && (
        <JoinWelcomeSheet
          challenge={challenge}
          onClose={() => setShowJoin(false)}
          onJoined={() => {
            setShowJoin(false);
            showToast("Day 1 starts today");
          }}
        />
      )}
      {showLeave && <LeaveModal onCancel={() => setShowLeave(false)} onLeave={handleLeave} />}
      {lightboxUrl && <PhotoLightbox photoUrl={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
      {videoUrl && <VideoLightbox url={videoUrl} onClose={() => setVideoUrl(null)} />}
    </div>
  );
}
