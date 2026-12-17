"use client";

import { useEffect, useRef, useState } from "react";
import LiftResults from "@/app/components/liftAnalyzer/LiftResults";
import {
  DEFAULT_PLATE_DIAMETER_CM,
  FILMING_TIPS,
  LIFT_TYPES,
  MAX_PLATE_DIAMETER_CM,
  MAX_SAVED_VIDEO_MB,
  MAX_VIDEO_SECONDS,
  MIN_PLATE_DIAMETER_CM,
} from "@/app/lib/liftAnalyzer/liftConfig";
import { LiftAnalysisError, analyzeLift, grabFrame, openVideo, plateAt } from "@/app/lib/liftAnalyzer/analyzeVideo";
import { canStoreVideo, saveLift, saveLiftTips } from "@/app/lib/liftAnalyzer/liftStore";

// Analyze tab: filming tips → lift type, plate size and video → tap the plate → progress → results.
// Everything runs on the phone; nothing is uploaded unless the member taps "Save to my lifts".

const PrimaryButton = ({ children, className = "", ...props }) => (
  <button
    {...props}
    className={`w-full rounded-full bg-rival-red py-3 text-sm font-bold text-white disabled:opacity-50 ${className}`}
  >
    {children}
  </button>
);

const SecondaryButton = ({ children, className = "", ...props }) => (
  <button
    {...props}
    className={`w-full rounded-full border border-border-strong py-3 text-sm font-bold text-foreground disabled:opacity-50 ${className}`}
  >
    {children}
  </button>
);

function FilmingTips({ onContinue }) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-lg font-extrabold text-foreground">Before you film</p>
        <p className="text-sm text-muted-2">A good clip makes good numbers. Snatch or clean & jerk, up to {MAX_VIDEO_SECONDS} seconds.</p>
      </div>
      <ol className="space-y-2">
        {FILMING_TIPS.map((tip, i) => (
          <li key={tip.title} className="flex gap-3 rounded-2xl border border-border-subtle bg-surface p-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rival-red/15 text-xs font-bold text-rival-red">
              {i + 1}
            </span>
            <div>
              <p className="text-sm font-bold text-foreground">{tip.title}</p>
              <p className="text-xs text-muted-2">{tip.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <PrimaryButton onClick={onContinue}>Got it</PrimaryButton>
    </div>
  );
}

function Setup({ liftType, setLiftType, plateCm, setPlateCm, onPick, busy, error }) {
  const inputRef = useRef(null);
  const plateOk = plateCm >= MIN_PLATE_DIAMETER_CM && plateCm <= MAX_PLATE_DIAMETER_CM;
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1.5 text-sm font-bold text-foreground">Lift</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Lift">
          {LIFT_TYPES.map((t) => (
            <button
              key={t.id}
              role="radio"
              aria-checked={liftType === t.id}
              onClick={() => setLiftType(t.id)}
              className={`rounded-xl border py-2.5 text-sm font-bold ${
                liftType === t.id ? "border-rival-red bg-rival-red/10 text-foreground" : "border-border-subtle bg-surface text-muted"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-sm font-bold text-foreground">Plate diameter (cm)</span>
        <input
          type="number"
          inputMode="decimal"
          min={MIN_PLATE_DIAMETER_CM}
          max={MAX_PLATE_DIAMETER_CM}
          step="0.5"
          value={Number.isFinite(plateCm) ? plateCm : ""}
          onChange={(e) => setPlateCm(e.target.value === "" ? Number.NaN : Number(e.target.value))}
          className="w-full rounded-xl border border-border-subtle bg-surface px-3 py-2.5 text-sm text-foreground"
        />
        <span className="mt-1 block text-[11px] text-muted-2">
          {plateOk
            ? `Competition bumper plates are ${DEFAULT_PLATE_DIAMETER_CM} cm. Used to turn the video into real distances.`
            : `Enter a size between ${MIN_PLATE_DIAMETER_CM} and ${MAX_PLATE_DIAMETER_CM} cm.`}
        </span>
      </label>

      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        data-testid="lift-video-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onPick(file);
        }}
      />
      <PrimaryButton disabled={busy || !plateOk} onClick={() => inputRef.current?.click()}>
        {busy ? "Opening the video…" : "Choose or record a video"}
      </PrimaryButton>
      {error && <p className="text-sm font-semibold text-rival-red">{error}</p>}
      <p className="text-[11px] text-muted-2">Your video stays on your phone. It&apos;s only uploaded if you save the lift.</p>
    </div>
  );
}

// First frame: the member taps the plate's centre; the plate's edge is found automatically and
// can be adjusted with the slider.
function PlatePicker({ frame, plate, setPlate, onAnalyze, onBack }) {
  const onTap = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * frame.w;
    const y = ((e.clientY - rect.top) / rect.height) * frame.h;
    setPlate(plateAt(frame.gray, frame.w, frame.h, x, y));
  };
  const maxR = Math.round(Math.min(frame.w, frame.h) / 2);
  return (
    <div className="space-y-3">
      <div>
        <p className="text-lg font-extrabold text-foreground">Tap the centre of the plate</p>
        <p className="text-sm text-muted-2">The plate nearest the camera. Then check the circle matches its edge.</p>
      </div>
      <div className="relative overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: `${frame.w} / ${frame.h}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local snapshot, not a remote image */}
        <img src={frame.dataUrl} alt="First frame of your video" className="absolute inset-0 h-full w-full" />
        <svg
          viewBox={`0 0 ${frame.w} ${frame.h}`}
          className="absolute inset-0 h-full w-full cursor-crosshair"
          onClick={onTap}
          data-testid="plate-picker"
        >
          {plate && (
            <>
              <circle cx={plate.x} cy={plate.y} r={plate.r} fill="none" stroke="#000" strokeOpacity="0.6" strokeWidth="4" />
              <circle cx={plate.x} cy={plate.y} r={plate.r} fill="none" stroke="var(--viz-1)" strokeWidth="2" />
              <circle cx={plate.x} cy={plate.y} r="4" fill="var(--viz-1)" stroke="#fff" strokeWidth="1.5" />
            </>
          )}
        </svg>
      </div>
      {plate ? (
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">Plate size on screen</span>
          <input
            type="range"
            min="4"
            max={maxR}
            step="0.5"
            value={plate.r}
            onChange={(e) => setPlate({ ...plate, r: Number(e.target.value) })}
            className="w-full accent-[var(--rival-red)]"
            aria-label="Plate size on screen"
          />
        </label>
      ) : (
        <p className="text-center text-xs text-muted-2">Tap the plate in the picture.</p>
      )}
      <PrimaryButton disabled={!plate} onClick={onAnalyze}>
        Analyze lift
      </PrimaryButton>
      <SecondaryButton onClick={onBack}>Choose another video</SecondaryButton>
    </div>
  );
}

function Progress({ progress, onCancel }) {
  const pct = progress.stage === "frames" ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="space-y-4 pt-6 text-center">
      <p className="text-lg font-extrabold text-foreground">Analyzing your lift…</p>
      <p className="text-sm text-muted-2">
        {progress.stage === "model" ? "Getting the body tracker ready (first time takes a moment)." : "Tracking the bar and your body, frame by frame."}
      </p>
      <div className="h-2 rounded-full bg-surface-raised" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 rounded-full bg-rival-red transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-xs text-muted-2">{pct}% · Keep this screen open. It all happens on your phone.</p>
      <SecondaryButton onClick={onCancel}>Cancel</SecondaryButton>
    </div>
  );
}

export default function AnalyzeFlow({ user, onSaved }) {
  const [stage, setStage] = useState("tips"); // tips | setup | plate | analyzing | results
  const [liftType, setLiftType] = useState(LIFT_TYPES[0].id);
  const [plateCm, setPlateCm] = useState(DEFAULT_PLATE_DIAMETER_CM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [source, setSource] = useState(null); // { file, video, url }
  const [frame, setFrame] = useState(null); // { gray, w, h, dataUrl }
  const [plate, setPlate] = useState(null);
  const [progress, setProgress] = useState({ stage: "model", done: 0, total: 1 });
  const [analysis, setAnalysis] = useState(null); // { result, overlay }
  const [saved, setSaved] = useState(null); // { id, videoSaved }
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [tips, setTips] = useState(null);
  const abortRef = useRef(null);

  // Let go of the video when leaving the page.
  const urlRef = useRef(null);
  useEffect(() => {
    urlRef.current = source?.url ?? null;
  }, [source]);
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    []
  );

  const reset = () => {
    abortRef.current?.abort();
    if (source?.url) URL.revokeObjectURL(source.url);
    setSource(null);
    setFrame(null);
    setPlate(null);
    setAnalysis(null);
    setSaved(null);
    setSaveError(null);
    setTips(null);
    setError(null);
    setStage("setup");
  };

  const pick = async (file) => {
    setBusy(true);
    setError(null);
    try {
      const opened = await openVideo(file);
      const canvas = document.createElement("canvas");
      const { gray, w, h } = await grabFrame(opened.video, 0, canvas);
      if (source?.url) URL.revokeObjectURL(source.url);
      setSource({ file, video: opened.video, url: opened.url });
      setFrame({ gray, w, h, dataUrl: canvas.toDataURL("image/jpeg", 0.85) });
      setPlate(null);
      setStage("plate");
    } catch (err) {
      setError(err instanceof LiftAnalysisError ? err.message : "Couldn't open that video. Try another one.");
    } finally {
      setBusy(false);
    }
  };

  const analyze = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ stage: "model", done: 0, total: 1 });
    setStage("analyzing");
    try {
      const out = await analyzeLift({
        video: source.video,
        plate,
        plateDiameterCm: plateCm,
        liftType,
        onProgress: setProgress,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setAnalysis(out);
      setStage("results");
    } catch (err) {
      if (controller.signal.aborted) {
        setStage("plate");
        return;
      }
      console.error("Lift analysis failed", err);
      setError(err instanceof LiftAnalysisError ? err.message : "Something went wrong analyzing this video. Try another clip.");
      setStage("plate");
    }
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    const out = await saveLift({
      userId: user.id,
      file: source.file,
      result: analysis.result,
      overlay: analysis.overlay,
      plateDiameterCm: plateCm,
      aiTips: tips,
    }).catch((err) => {
      console.error("Saving the lift failed", err);
      return { status: "error", message: "Couldn't save this lift. Try again." };
    });
    setSaving(false);
    if (out.status === "ok") {
      setSaved({ id: out.lift.id, videoSaved: out.videoSaved });
      onSaved?.();
    } else if (out.status === "unavailable") setSaveError("Saving lifts isn't available yet.");
    else setSaveError(out.message);
  };

  const onTips = (newTips) => {
    setTips(newTips);
    if (saved) saveLiftTips(saved.id, newTips);
  };

  if (stage === "tips") return <FilmingTips onContinue={() => setStage("setup")} />;
  if (stage === "setup")
    return (
      <Setup
        liftType={liftType}
        setLiftType={setLiftType}
        plateCm={plateCm}
        setPlateCm={setPlateCm}
        onPick={pick}
        busy={busy}
        error={error}
      />
    );
  if (stage === "plate")
    return (
      <>
        {error && <p className="mb-3 rounded-xl bg-rival-red/10 p-3 text-sm font-semibold text-rival-red">{error}</p>}
        <PlatePicker frame={frame} plate={plate} setPlate={setPlate} onAnalyze={analyze} onBack={reset} />
      </>
    );
  if (stage === "analyzing") return <Progress progress={progress} onCancel={() => abortRef.current?.abort()} />;

  const bigVideo = source?.file && !canStoreVideo(source.file);
  return (
    <LiftResults videoSrc={source?.url} result={analysis.result} overlay={analysis.overlay} tips={tips} onTips={onTips}>
      <div className="space-y-2">
        {saved ? (
          <p className="rounded-xl border border-border-subtle bg-surface p-3 text-center text-sm font-semibold text-foreground">
            ✓ Saved to My lifts{saved.videoSaved ? "" : " (numbers only)"}
          </p>
        ) : (
          <>
            <PrimaryButton onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save to my lifts"}
            </PrimaryButton>
            {bigVideo && (
              <p className="text-center text-[11px] text-muted-2">
                This video is over {MAX_SAVED_VIDEO_MB} MB, so only the numbers will be saved.
              </p>
            )}
            {saveError && <p className="text-center text-sm font-semibold text-rival-red">{saveError}</p>}
          </>
        )}
        <SecondaryButton onClick={reset}>Analyze another lift</SecondaryButton>
      </div>
    </LiftResults>
  );
}

