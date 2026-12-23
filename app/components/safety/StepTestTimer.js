"use client";

import { useEffect, useRef, useState } from "react";
import { formatClock } from "@/app/lib/safetyPrep";

// A countdown with an audible metronome, for the Step Test (and an assessment's step test event).
// `cadence`: beats per minute from Admin > Safety Prep (no metronome until it's set). The beat is a
// short click from the Web Audio API, louder on every fourth beat ("up, up, down, down").
export default function StepTestTimer({ seconds = 300, cadence = null, stepHeight = "", instructions = "", demoVideoUrl = "", onFinish }) {
  const [left, setLeft] = useState(seconds);
  const [running, setRunning] = useState(false);
  const [sound, setSound] = useState(true);
  const audio = useRef(null);
  const beat = useRef(0);
  const endAt = useRef(0);
  const done = useRef(onFinish);

  useEffect(() => {
    done.current = onFinish;
  }, [onFinish]);

  // The countdown.
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) {
        setRunning(false);
        done.current?.(seconds);
      }
    }, 200);
    return () => clearInterval(id);
  }, [running, seconds]);

  // The metronome.
  useEffect(() => {
    if (!running || !cadence || !sound) return;
    const ctx = audio.current;
    if (!ctx) return;
    const click = () => {
      const strong = beat.current % 4 === 0;
      beat.current += 1;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = strong ? 1200 : 880;
      gain.gain.setValueAtTime(strong ? 0.5 : 0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    };
    click();
    const id = setInterval(click, 60000 / cadence);
    return () => clearInterval(id);
  }, [running, cadence, sound]);

  useEffect(() => () => audio.current?.close?.().catch(() => {}), []);

  const start = () => {
    // Audio has to start from a tap (browser autoplay rules).
    if (!audio.current && typeof window !== "undefined") {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audio.current = new Ctx();
    }
    audio.current?.resume?.();
    beat.current = 0;
    endAt.current = Date.now() + left * 1000;
    setRunning(true);
  };
  const stop = () => {
    setRunning(false);
    const kept = seconds - left;
    if (kept > 0) done.current?.(kept, { stopped: true });
  };
  const reset = () => {
    setRunning(false);
    setLeft(seconds);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-border-subtle bg-surface p-4" data-testid="step-timer">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-label uppercase text-muted-2">Countdown</p>
          <p className="font-mono text-display tabular-nums text-foreground" aria-live="off" data-testid="step-timer-left">
            {formatClock(left)}
          </p>
        </div>
        <div className="text-right text-meta text-muted">
          <p data-testid="step-timer-cadence">{cadence ? `${cadence} beats per minute` : "Cadence not set yet"}</p>
          {stepHeight && <p>Step height: {stepHeight}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {running ? (
          <button type="button" onClick={stop} className="btn btn-primary flex-1">
            Stop
          </button>
        ) : (
          <button type="button" onClick={start} disabled={left === 0} className="btn btn-primary flex-1" data-testid="step-timer-start">
            {left === seconds ? "Start" : "Resume"}
          </button>
        )}
        <button type="button" onClick={reset} disabled={running || left === seconds} className="btn btn-accent-outline px-4">
          Reset
        </button>
        <button
          type="button"
          onClick={() => setSound((v) => !v)}
          aria-pressed={sound}
          disabled={!cadence}
          className="min-h-11 rounded-full border border-border-subtle px-4 text-meta font-semibold text-foreground-secondary disabled:opacity-50"
        >
          {sound ? "Sound on" : "Sound off"}
        </button>
      </div>
      {!cadence && <p className="text-meta text-muted-2">The metronome starts working once the cadence is set in Admin &gt; Safety Prep.</p>}
      <div className="text-meta text-muted">
        <p className="font-semibold text-foreground-secondary">How to do it</p>
        {instructions ? (
          <p className="mt-1 whitespace-pre-line">{instructions}</p>
        ) : (
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Stand facing the step. Turn your sound up.</li>
            <li>On each beat: step up with one foot, up with the other, down with the first, down with the other.</li>
            <li>Keep the beat for the whole time. Stop if you feel dizzy, faint or pain.</li>
          </ol>
        )}
      </div>
      {demoVideoUrl ? (
        <a href={demoVideoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-meta font-semibold text-rival-red">
          Watch the demo video ↗
        </a>
      ) : (
        <p className="rounded-xl border border-dashed border-border-subtle px-3 py-4 text-center text-meta text-muted-2" data-testid="step-demo-placeholder">
          Demo video coming soon.
        </p>
      )}
    </div>
  );
}
