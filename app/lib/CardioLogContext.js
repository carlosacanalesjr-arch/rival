"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { useAuth } from "@/app/lib/AuthContext";

// Records what an athlete *actually did* on a TrainingFlow day when they swapped a
// prescribed cardio exercise for an equivalent one via the Cardio Converter (requirement 5:
// "save substituted workouts with the actual exercise done, and exclude substitutes from
// that original exercise's leaderboard"). This app has no backend for per-exercise
// values/leaderboards at all yet — not for cardio, not for anything else in TrainingFlow,
// which only tracks boolean day-complete (see ProgramsContext.js) — so there is no real
// leaderboard surface for this to plug into today. This context is the groundwork: it
// persists the real logged entry (same useSyncExternalStore + localStorage pattern as
// FoundationContext/ExerciseContentContext, since this app's only real backend is auth) with
// an explicit `isSubstitute` flag and the original exercise's name, plus `filterOriginalOnly`
// below so that whenever a real per-exercise leaderboard is built, excluding substitutes is a
// one-line filter rather than a data-model change.
const CardioLogContext = createContext(null);

const STORAGE_KEY = "rival_cardio_log_v1";

let cachedRaw;
let cachedStore = {};
const listeners = new Set();

function readRaw() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function getSnapshot() {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedStore = raw ? JSON.parse(raw) : {};
    } catch {
      cachedStore = {};
    }
  }
  return cachedStore;
}

const EMPTY_STORE = {};
function getServerSnapshot() {
  return EMPTY_STORE;
}

function subscribe(callback) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function writeStore(nextStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextStore));
  } catch {
    // Storage full or unavailable — the logged entry just won't survive a reload.
  }
  cachedRaw = undefined;
  listeners.forEach((listener) => listener());
}

// One entry per (program, week, day, exerciseKey) slot — a re-log for the same slot
// overwrites, matching how day-completion itself works (toggle, not append).
function entryKey({ programId, week, day, exerciseKey }) {
  return `${programId}:${week}:${day}:${exerciseKey}`;
}

export function CardioLogProvider({ children }) {
  const { user } = useAuth();
  const accountKey = user?.email || "guest";
  const store = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const entries = store[accountKey] || {};

  // originalExerciseName/originalAmount/originalUnit describe what was actually prescribed —
  // kept alongside the substitute so a future leaderboard can show "swapped from X" and so
  // filterOriginalOnly can tell a straight log of the prescribed exercise apart from a swap.
  const logSubstitution = ({
    programId,
    week,
    day,
    exerciseKey,
    exerciseName,
    amount,
    unit,
    originalExerciseName,
    originalAmount,
    originalUnit,
  }) => {
    const key = entryKey({ programId, week, day, exerciseKey });
    const nextAccount = {
      ...entries,
      [key]: {
        exerciseName,
        amount,
        unit,
        originalExerciseName,
        originalAmount,
        originalUnit,
        isSubstitute: exerciseName !== originalExerciseName,
        loggedAt: new Date().toISOString(),
      },
    };
    writeStore({ ...store, [accountKey]: nextAccount });
  };

  const entryFor = ({ programId, week, day, exerciseKey }) => entries[entryKey({ programId, week, day, exerciseKey })] || null;

  return (
    <CardioLogContext.Provider value={{ entries, logSubstitution, entryFor }}>{children}</CardioLogContext.Provider>
  );
}

export function useCardioLog() {
  const ctx = useContext(CardioLogContext);
  if (!ctx) {
    throw new Error("useCardioLog must be used within a CardioLogProvider");
  }
  return ctx;
}

// Given a flat list of logged entries (e.g. Object.values(entries) for one or many athletes,
// once a real per-exercise leaderboard exists to feed it), returns only the ones that count
// toward `exerciseName`'s own leaderboard — i.e. drops anything logged as a substitute away
// from that exercise. A straight (non-substituted) log of `exerciseName` always counts.
export function filterOriginalOnly(allEntries, exerciseName) {
  return allEntries.filter((entry) => entry.exerciseName === exerciseName && !entry.isSubstitute);
}
