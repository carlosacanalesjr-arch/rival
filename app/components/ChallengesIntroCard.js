"use client";

import { useSyncExternalStore } from "react";
import { CheckIcon, FlagIcon } from "@/app/components/CategoryIcon";

// "How Challenges Work" explainer at the top of the Challenges tab. First visit it's fully
// open; "Got it" collapses it to a one-line header the athlete can re-open, and the X hides it
// entirely. That choice is a per-device convenience, kept in localStorage with the same
// useSyncExternalStore pattern as ThemeContext.js.
const STORAGE_KEY = "rival_challenges_intro_v1";
const STATES = ["expanded", "collapsed", "dismissed"];
const listeners = new Set();

function getSnapshot() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return STATES.includes(raw) ? raw : "expanded";
  } catch {
    return "expanded";
  }
}

// Nothing renders on the server / first hydration pass — avoids flashing the full card at a
// returning athlete who already collapsed or dismissed it.
function getServerSnapshot() {
  return null;
}

function subscribe(callback) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function setIntroState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, state);
  } catch {
    // Storage unavailable — the choice just won't survive a reload.
  }
  listeners.forEach((l) => l());
}

function InfoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16v-4M12 8h.01" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    </svg>
  );
}

const STEPS = ["Join a challenge", "Complete the workout", "Submit your result + photo"];

export default function ChallengesIntroCard() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (state === null || state === "dismissed") return null;

  const expanded = state === "expanded";

  return (
    <section className="relative overflow-hidden rounded-2xl border border-border-subtle bg-surface">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rival-red to-orange-500" aria-hidden />

      <div className="flex items-center gap-3 px-4 pb-3 pt-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rival-red/15 text-rival-red">
          <InfoIcon />
        </span>
        <button
          onClick={() => setIntroState(expanded ? "collapsed" : "expanded")}
          aria-expanded={expanded}
          className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 text-left"
        >
          <h2 className="text-sm font-bold text-foreground">How Challenges Work</h2>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={`shrink-0 text-muted-2 transition-transform ${expanded ? "rotate-180" : ""}`}
            aria-hidden
          >
            <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          onClick={() => setIntroState("dismissed")}
          aria-label="Dismiss How Challenges Work"
          className="flex h-11 w-9 shrink-0 items-center justify-center text-muted-2 hover:text-foreground"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {expanded && (
        <div className="px-4 pb-4">
          <p className="text-sm leading-relaxed text-muted">
            Challenges are designed to add a little extra to your usual training and push you alongside a community
            built on friendly competition. Join a challenge, complete the workout, then submit your result with a photo
            as proof.
          </p>

          <ol className="mt-3 grid grid-cols-3 gap-2">
            {STEPS.map((step, i) => (
              <li key={step} className="rounded-xl border border-border-subtle bg-background p-2.5">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rival-red text-[10px] font-extrabold text-white">
                  {i + 1}
                </span>
                <p className="mt-1.5 text-[11px] font-semibold leading-snug text-foreground-secondary">{step}</p>
              </li>
            ))}
          </ol>

          <div className="mt-3 rounded-xl border border-border-subtle bg-background p-3">
            <p className="text-xs font-bold text-foreground">Earning points</p>
            <ul className="mt-1.5 space-y-1 text-xs text-muted">
              <li className="flex justify-between">
                <span>Join a challenge</span>
                <span className="font-semibold text-foreground-secondary">+1</span>
              </li>
              <li className="flex justify-between">
                <span>Submit a photo-backed result</span>
                <span className="font-semibold text-foreground-secondary">+1</span>
              </li>
              <li className="flex justify-between">
                <span>Finish 1st / 2nd / 3rd</span>
                <span className="font-semibold text-foreground-secondary">+15 / +10 / +5</span>
              </li>
            </ul>
            <p className="mt-1.5 text-[11px] text-muted-2">
              Placement bonuses are awarded when a challenge ends. Leaving a challenge removes the points you earned
              from it.
            </p>
          </div>

          <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-amber-400">
              <ShieldIcon /> Keep it honest
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Every submission requires photo proof, and any member can flag a result that doesn&apos;t look right.
              Flagged results are reviewed. If a result is found to be invalid, it will be removed from the leaderboard
              and you&apos;ll lose the points you earned from that challenge, plus 1 penalty point. Your results only
              mean something if they&apos;re real.
            </p>
            <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-2">
              <FlagIcon size={11} /> Use Flag on any leaderboard result to report it.
            </p>
          </div>

          <button
            onClick={() => setIntroState("collapsed")}
            className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-border-subtle text-xs font-bold text-foreground hover:bg-surface-raised"
          >
            <CheckIcon size={12} /> Got it
          </button>
        </div>
      )}
    </section>
  );
}
