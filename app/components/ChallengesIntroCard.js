"use client";

import { useSyncExternalStore } from "react";

// "How challenges work": a compact box at the top of the Challenges tab. One short line and a
// "Learn more" toggle that opens the full rules; collapsed by default. Members can dismiss it.
// The choice is kept per device in localStorage (v2 key, so everyone starts collapsed; anyone who
// dismissed the old box stays dismissed).
const STORAGE_KEY = "rival_challenges_intro_v2";
const OLD_KEY = "rival_challenges_intro_v1";
const STATES = ["expanded", "collapsed", "dismissed"];
const listeners = new Set();

function getSnapshot() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (STATES.includes(raw)) return raw;
    return localStorage.getItem(OLD_KEY) === "dismissed" ? "dismissed" : "collapsed";
  } catch {
    return "collapsed";
  }
}

// Nothing renders on the server / first hydration pass, so a member who dismissed it never sees
// it flash.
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
    // Storage unavailable: the choice just won't survive a reload.
  }
  listeners.forEach((l) => l());
}

export const INTRO_LINE = "Join, log your results with proof, finish to earn points.";

const RULES = [
  ["Join", "Pick a challenge and join it. Some close to new members once they start; each page shows when."],
  ["Log with proof", "Each result needs its proof: a photo or app screenshot, a monitor photo, or a video ending with your one-time code."],
  ["Earn points", "Competitive challenges give points and have a leaderboard. Personal challenges give badges, not points."],
  ["Keep it honest", "Results can be reviewed or disputed. Invalid results lose points."],
];

export default function ChallengesIntroCard() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (state === null || state === "dismissed") return null;
  const expanded = state === "expanded";

  return (
    <section aria-labelledby="how-challenges-work" className="rounded-2xl border border-rival-red/20 bg-rival-red/[0.06] px-3.5 py-2.5" data-testid="challenges-intro">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 id="how-challenges-work" className="text-meta font-semibold text-foreground">
            How challenges work
          </h2>
          <p className="text-meta text-muted">
            {INTRO_LINE}{" "}
            <button
              type="button"
              onClick={() => setIntroState(expanded ? "collapsed" : "expanded")}
              aria-expanded={expanded}
              aria-controls="how-challenges-rules"
              className="font-semibold text-rival-red underline-offset-2 hover:underline"
              data-testid="intro-learn-more"
            >
              {expanded ? "Show less" : "Learn more"}
            </button>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIntroState("dismissed")}
          aria-label="Dismiss How challenges work"
          className="-mr-2 -mt-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:text-foreground"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {expanded && (
        <ol id="how-challenges-rules" className="mt-2 space-y-1.5 border-t border-rival-red/15 pt-2" data-testid="intro-rules">
          {RULES.map(([title, line], i) => (
            <li key={title} className="flex gap-2 text-meta">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rival-red text-[11px] font-bold text-white">{i + 1}</span>
              <span className="text-muted">
                <span className="font-semibold text-foreground-secondary">{title}.</span> {line}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
