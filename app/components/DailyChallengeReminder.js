"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useChallenges } from "@/app/lib/ChallengesContext";
import { dueLine, dueToday } from "@/app/lib/hundredDays";

// Counts as opening the app again: back after this long in the background.
const REOPEN_AFTER_MS = 30 * 60 * 1000;
const SHOW_DELAY_MS = 1500;

// The in-app reminder for the 100-day daily challenges (app/lib/hundredDays.js). Each time the
// member opens the app with today's goal not done in any daily challenge they joined, one pop-up
// lists them all: "Day 12: 40/100 push-ups done. Finish today's set." "Log reps" opens the
// challenge with the log screen; "Later" hides it until the next time they open the app.
// Opening the app: a page load, or coming back after REOPEN_AFTER_MS in the background.
export default function DailyChallengeReminder() {
  const { user } = useAuth();
  const { challenges, loaded, refresh } = useChallenges();
  const router = useRouter();
  const [due, setDue] = useState(null);
  const userId = user?.id || null;
  // An "open" waiting to be checked once the member's challenges are loaded.
  const pendingOpen = useRef(true);
  const hiddenAt = useRef(null);
  const latest = useRef(challenges);

  useEffect(() => {
    latest.current = challenges;
  }, [challenges]);

  const check = useCallback(() => {
    const joined = latest.current.filter((c) => c.hundredDays && c.joined && c.myResult);
    const list = dueToday(joined.map((c) => ({ ...c.myResult, challengeId: c.id })));
    setDue(list.length ? list : null);
  }, []);

  // Check an open once the member's challenges are in.
  useEffect(() => {
    if (!userId || !loaded || !pendingOpen.current) return;
    pendingOpen.current = false;
    const t = setTimeout(check, SHOW_DELAY_MS);
    return () => clearTimeout(t);
  }, [userId, loaded, check]);

  // Back in the app after a while: a new open. Fetch fresh progress first (they may have logged
  // on another device).
  useEffect(() => {
    if (!userId) return;
    let t = null;
    const onVisibility = async () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
      hiddenAt.current = null;
      if (away < REOPEN_AFTER_MS) return;
      await refresh();
      t = setTimeout(check, SHOW_DELAY_MS);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (t) clearTimeout(t);
    };
  }, [userId, refresh, check]);

  // A new sign-in is a new open.
  useEffect(() => {
    if (!userId) pendingOpen.current = true;
  }, [userId]);

  if (!due || !userId) return null;
  const later = () => setDue(null);
  const logReps = (id) => {
    setDue(null);
    router.push(`/challenges/${id}?submit=1`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-reminder-title"
      className="fixed inset-0 z-[55] flex items-end justify-center bg-black/70 p-4 sm:items-center"
      onClick={later}
      data-testid="daily-reminder"
    >
      <div className="w-full max-w-sm rounded-3xl border border-border-subtle bg-surface p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <p id="daily-reminder-title" className="text-xs font-bold uppercase tracking-wide text-rival-red">
          {due.length === 1 ? "Daily challenge" : "Daily challenges"}
        </p>
        <ul className="mt-3 space-y-2">
          {due.map((d) => (
            <li key={d.id}>
              {due.length === 1 ? (
                <p className="text-lg font-extrabold leading-snug text-foreground">{dueLine(d)}</p>
              ) : (
                <button type="button" onClick={() => logReps(d.id)} className="w-full rounded-xl border border-border-subtle bg-surface-raised px-3 py-2 text-left">
                  <span className="block text-sm font-bold text-foreground">{dueLine(d)}</span>
                  <span className="block text-meta text-muted-2">{d.title}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-foreground-secondary">{due.every((d) => d.unit === "mi") ? "Get today's run in." : "Finish today's set."}</p>
        <button type="button" autoFocus onClick={() => logReps(due[0].id)} className="btn btn-primary mt-5 w-full">
          {due[0].unit === "mi" ? "Log a run" : "Log reps"}
        </button>
        <button type="button" onClick={later} className="btn btn-secondary mt-2 w-full">
          Later
        </button>
      </div>
    </div>
  );
}
