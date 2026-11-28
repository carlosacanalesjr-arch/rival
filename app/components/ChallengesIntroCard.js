"use client";

import { useSyncExternalStore } from "react";

// "How Challenges Work" — the standout section at the top of the Challenges tab: two lines of
// intro plus three step cards (Join → Compete → Earn) on a subtle accent background. Members can
// collapse it to its header or dismiss it entirely; that choice is a per-device convenience kept
// in localStorage (same key as before, so anyone who already dismissed it stays dismissed).
//
// The steps sit side by side once the section itself is at least 32rem wide (a container query,
// not a screen breakpoint). The Challenges page is a phone-width column until desktop (lg+),
// where it widens past that, so the steps stack on phones and tablets and go 3-up on desktop.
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

// Nothing renders on the server / first hydration pass — avoids flashing the full section at a
// returning member who already collapsed or dismissed it.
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

const STEPS = [
  { title: "Join", line: "Pick a challenge and commit." },
  { title: "Compete", line: "Complete the workout and upload your result with a photo." },
  { title: "Earn", line: "Climb the leaderboard and win points at the end." },
];

export default function ChallengesIntroCard() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (state === null || state === "dismissed") return null;
  const expanded = state === "expanded";

  return (
    <section
      aria-labelledby="how-challenges-work"
      className="@container rounded-3xl border border-rival-red/20 bg-rival-red/[0.06] p-5"
    >
      <div className="flex items-center gap-2">
        <button
          onClick={() => setIntroState(expanded ? "collapsed" : "expanded")}
          aria-expanded={expanded}
          className="-my-2 flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 text-left"
        >
          <h2 id="how-challenges-work" className="text-heading text-foreground">
            How Challenges Work
          </h2>
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={`shrink-0 text-muted transition-transform ${expanded ? "rotate-180" : ""}`}
            aria-hidden
          >
            <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          onClick={() => setIntroState("dismissed")}
          aria-label="Dismiss How Challenges Work"
          className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:text-foreground"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {expanded && (
        <>
          <p className="mt-3 text-body text-foreground-secondary">Push your training further with friendly competition.</p>
          <p className="mt-1 text-body text-muted">
            Keep it honest: results need photo proof, and invalid results lose points.
          </p>

          <ol className="mt-5 grid gap-3 @lg:grid-cols-3">
            {STEPS.map((step, i) => (
              <li
                key={step.title}
                className="flex items-start gap-4 rounded-2xl border border-border-subtle bg-surface p-4 @lg:flex-col @lg:gap-3"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rival-red text-heading text-white">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-subheading text-foreground">{step.title}</p>
                  <p className="mt-0.5 text-body text-muted">{step.line}</p>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
