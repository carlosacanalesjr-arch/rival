"use client";

import { goalSport } from "@/app/lib/runningGoals";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { authFetch } from "@/app/lib/authFetch";
import { linkWords, PROGRAM_FOCUS, SUGGESTION_MAX_DISMISSALS } from "@/app/lib/programChallenges";
import { getAgency } from "@/app/lib/safetyPrep";
import CategoryIcon from "@/app/components/CategoryIcon";
import JoinWelcomeSheet from "@/app/components/JoinWelcomeSheet";

// Programs ↔ challenges UI (rules in app/lib/programChallenges.js): the "Want to compete while you
// train?" suggestion and the "Nice work! Log this run for your challenge?" prompt, both shown on a
// program's training screen (TrainingFlow.js).

const API = "/api/programs/challenge-link";

// Tells the server a linked program's day was checked off (or unchecked) today, for the daily
// "log it" reminder. Best effort: nothing in the app waits on it.
export function recordProgramWorkout(programId, done) {
  authFetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "workout", programId, done }),
  }).catch(() => {});
}

// How many times the member said "Not now" to each program's suggestion, from the server.
// `loaded` stays false until it's known (and on any error, so nothing shows by mistake).
export function useSuggestionDismissals(enabled) {
  const [state, setState] = useState({ dismissals: {}, today: null, loaded: false });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    authFetch(API)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setState({ dismissals: data.dismissals || {}, today: data.today, loaded: true });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const dismiss = useCallback((programId) => {
    // Count it locally right away; the server keeps the real number.
    setState((prev) => {
      const current = prev.dismissals[programId]?.count || 0;
      return {
        ...prev,
        dismissals: { ...prev.dismissals, [programId]: { count: Math.min(SUGGESTION_MAX_DISMISSALS, current + 1), day: prev.today } },
      };
    });
    authFetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss", programId }),
    }).catch(() => {});
  }, []);

  return { ...state, dismiss };
}

// The day the suggestion last showed for a program on this device, so coming back to the training
// screen (e.g. after looking at a challenge and not joining) doesn't show it again the same day.
const shownKey = (programId) => `rival:challenge-suggestion-shown:${programId}`;
export function markSuggestionShown(programId, today) {
  try {
    if (today) localStorage.setItem(shownKey(programId), today);
  } catch {}
  // For analytics (/admin/analytics: program → challenge conversion). Best effort.
  authFetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "shown", programId }),
  }).catch(() => {});
}
function lastShownDay(programId) {
  try {
    return localStorage.getItem(shownKey(programId));
  } catch {
    return null;
  }
}

// Should the suggestion show for this program now? Always on starting it (until "Not now" twice);
// otherwise at most once a day, never on the day of a "Not now".
export function shouldSuggest({ programId, dismissal, today, justStarted }) {
  const count = dismissal?.count || 0;
  if (count >= SUGGESTION_MAX_DISMISSALS) return false;
  if (justStarted) return true;
  if (!today || dismissal?.day === today) return false;
  return lastShownDay(programId) !== today;
}

function Sheet({ labelledBy, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-5">{children}</div>
    </div>
  );
}

function challengeWhen(c) {
  if (c.dateRange) return c.upcoming ? `${c.dateRange} · starts ${c.startLabel}` : c.dateRange;
  return c.upcoming ? `Starts ${c.startLabel}` : `Ends ${c.endDate}`;
}

// "Want to compete while you train? Join a running challenge." Join opens the same join screen as
// everywhere else (JoinWelcomeSheet: rules + "I agree, let's go"); once they've joined, the
// training screen stops showing this (they're in a challenge).
export function ChallengeSuggestionSheet({ programId, category, challenges, onNotNow }) {
  const words = linkWords(category);
  const [joining, setJoining] = useState(null); // the challenge whose join screen is open
  if (joining) {
    return (
      <JoinWelcomeSheet
        challenge={joining}
        source={{ type: "program_suggestion", programId }}
        onClose={() => setJoining(null)}
        onJoined={() => setJoining(null)}
      />
    );
  }
  return (
    <Sheet labelledBy="challenge-suggestion-title">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rival-red/10 text-rival-red">
        <CategoryIcon category={category} size={20} />
      </span>
      <h3 id="challenge-suggestion-title" className="mt-3 text-base font-bold text-foreground">
        {words.suggestTitle}
      </h3>
      <p className="mt-1 text-sm text-muted">{words.suggestLine}</p>
      <ul className="mt-4 max-h-72 divide-y divide-border-subtle overflow-y-auto rounded-xl border border-border-subtle">
        {challenges.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-semibold text-foreground">{c.title}</span>
              <span className="block truncate text-meta text-muted-2">{challengeWhen(c)}</span>
            </span>
            <button onClick={() => setJoining(c)} className="btn btn-sm btn-primary shrink-0">
              Join
            </button>
          </li>
        ))}
      </ul>
      <SafetyAssessmentLinks programId={programId} />
      <button autoFocus onClick={onNotNow} className="btn btn-secondary mt-4 w-full">
        Not now
      </button>
    </Sheet>
  );
}

// Public Safety Prep programs: also suggest their agencies' practice assessments (the ones listed).
function SafetyAssessmentLinks({ programId }) {
  const keys = PROGRAM_FOCUS[programId]?.agencies || [];
  const agencies = keys.map((k) => getAgency(k)).filter((a) => a && !a.hidden);
  if (!agencies.length) return null;
  return (
    <div className="mt-4" data-testid="suggested-assessments">
      <p className="text-meta font-semibold text-foreground">Practice your agency&apos;s assessment</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {agencies.map((a) => (
          <li key={a.key}>
            <Link href={`/safety-prep/${a.key}`} className="inline-flex min-h-9 items-center rounded-full border border-border-subtle px-3 text-meta font-semibold text-foreground-secondary hover:text-foreground">
              {a.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// "Nice work! Log this run for your challenge?" Log opens the challenge's log form (today's date is
// already picked); the member still enters the amount and adds the photo. Goal challenges: one
// button per sport, since a log counts toward every challenge of that sport they've joined
// (HYROX: one for Row, one for SkiErg). Others: one per challenge.
export function LogWorkoutPrompt({ category, challenges, onLater }) {
  const words = linkWords(category);
  const goalKey = (c) => (c.kind === "running-goal" ? `goal:${c.sport || "run"}` : c.id);
  const targets = [...new Map(challenges.map((c) => [goalKey(c), c])).values()];
  const running = challenges.every((c) => c.kind === "running-goal") && targets.length === 1;
  return (
    <Sheet labelledBy="log-workout-title">
      <h3 id="log-workout-title" className="text-base font-bold text-foreground">
        {words.promptTitle}
      </h3>
      <p className="mt-1 text-sm text-muted">
        {running
          ? challenges.length > 1
            ? `It counts toward all ${challenges.length} of your ${category === "Running" ? "running" : category} challenges.`
            : `It counts toward ${challenges[0].title}.`
          : "Add your result and photo so it counts."}
      </p>
      <div className="mt-4 space-y-2">
        {targets.map((c) => (
          <Link key={c.id} href={`/challenges/${c.id}?submit=1`} className="btn btn-primary w-full">
            {targets.length === 1
              ? words.logLabel
              : c.kind === "running-goal"
                ? `${words.logLabel} · ${goalSport(c).name}`
                : `${words.logLabel} · ${c.title}`}
          </Link>
        ))}
        <button onClick={onLater} className="btn btn-secondary w-full">
          Later
        </button>
      </div>
    </Sheet>
  );
}
