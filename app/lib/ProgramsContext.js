"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { programs as initialPrograms } from "@/app/lib/programsData";
import { useAuth } from "@/app/lib/AuthContext";
import { authFetch } from "@/app/lib/authFetch";

const ProgramsContext = createContext(null);

// A member's enrollment and progress for one program. Saved to the server after every change
// (app/api/programs/state, app/lib/server/programEnrollmentStore.js) and loaded back on sign-in,
// so it survives reloads and follows the member across devices.
const ENROLLMENT_DEFAULTS = {
  joined: false,
  currentWeek: 0,
  completedDays: {},
  enrolledLevel: null,
  enrolledFocus: null,
  roundsCompletedAtLevel: 0,
  hasCompletedLevel: false,
};

const pickEnrollment = (p) => ({
  joined: Boolean(p.joined),
  currentWeek: p.currentWeek || 0,
  completedDays: p.completedDays || {},
  enrolledLevel: p.enrolledLevel ?? null,
  enrolledFocus: p.enrolledFocus ?? null,
  roundsCompletedAtLevel: p.roundsCompletedAtLevel || 0,
  hasCompletedLevel: Boolean(p.hasCompletedLevel),
});

const RETRY_MS = 2000;

// Saves one program's enrollment and progress to the member's account. `updatedAt` only ever
// grows, so the server can always tell the newest save. One retry on failure, with whatever
// the program looks like by then (only if nothing newer was sent meanwhile).
async function saveToServer(program, refs, attempt = 1) {
  const { userIdRef, lastChangeRef, programsRef, mergeSaved } = refs;
  const userId = userIdRef.current;
  if (!userId) return;
  const updatedAt = Math.max(Date.now(), (lastChangeRef.current[program.id] || 0) + 1);
  lastChangeRef.current[program.id] = updatedAt;
  const enrollment = { ...pickEnrollment(program), updatedAt };
  try {
    const res = await authFetch("/api/programs/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ programId: program.id, enrollment }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (userIdRef.current !== userId) return;
    const fields = { enrolledCount: data.enrolledCount ?? program.enrolledCount };
    // Another device saved something newer: show that instead.
    if (data.record && data.record.updatedAt > updatedAt) {
      lastChangeRef.current[program.id] = data.record.updatedAt;
      Object.assign(fields, pickEnrollment(data.record));
    }
    mergeSaved(program.id, fields);
  } catch (err) {
    console.error("Couldn't save program progress", err);
    // One retry, with whatever this program looks like by then (only if nothing newer was sent).
    if (attempt === 1 && lastChangeRef.current[program.id] === updatedAt) {
      setTimeout(() => {
        const latest = programsRef.current.find((p) => p.id === program.id);
        if (latest && lastChangeRef.current[program.id] === updatedAt) saveToServer(latest, refs, 2);
      }, RETRY_MS);
    }
  }
}

export function ProgramsProvider({ children }) {
  const { user, initializing } = useAuth();
  const [programs, setPrograms] = useState(initialPrograms);
  // The latest list, updated synchronously so back-to-back changes build on each other.
  const programsRef = useRef(initialPrograms);
  const userIdRef = useRef(null);
  // programId -> updatedAt of the newest change made on this device (to ignore older data).
  const lastChangeRef = useRef({});

  const apply = useCallback((list) => {
    programsRef.current = list;
    setPrograms(list);
  }, []);

  const mergeSaved = useCallback(
    (id, fields) => apply(programsRef.current.map((p) => (p.id === id ? { ...p, ...fields } : p))),
    [apply]
  );

  // Load real enrolled counts, and the signed-in member's saved progress (or clear it on sign-out).
  useEffect(() => {
    if (initializing) return;
    const userId = user?.id ?? null;
    userIdRef.current = userId;
    lastChangeRef.current = {};
    let cancelled = false;
    (async () => {
      let data = null;
      try {
        const res = await authFetch("/api/programs/state");
        if (res.ok) data = await res.json();
        else console.error("Couldn't load program progress", res.status);
      } catch (err) {
        console.error("Couldn't load program progress", err);
      }
      if (cancelled) return;
      const counts = data?.counts || {};
      const mine = data?.mine || {};
      apply(
        programsRef.current.map((p) => {
          const next = { ...p, enrolledCount: counts[p.id] ?? p.enrolledCount ?? 0 };
          if (!userId) return { ...next, ...ENROLLMENT_DEFAULTS };
          const saved = mine[p.id];
          // A change made on this device while loading wins over what was saved before it.
          if (!saved || (lastChangeRef.current[p.id] || 0) > saved.updatedAt) return next;
          return { ...next, ...pickEnrollment(saved) };
        })
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, initializing, apply]);

  const save = (program) => saveToServer(program, { userIdRef, lastChangeRef, programsRef, mergeSaved });

  // Changes one program's record and saves it.
  const update = (id, fn) => {
    const current = programsRef.current.find((p) => p.id === id);
    if (!current) return;
    const next = fn(current);
    apply(programsRef.current.map((p) => (p.id === id ? next : p)));
    save(next);
  };

  // Starting a program needs an account, so the progress has somewhere to be saved.
  // Returns { needsLogin: true } when signed out.
  const toggleEnroll = (id) => {
    if (!userIdRef.current) return { needsLogin: true };
    update(id, (p) => {
      const joined = !p.joined;
      return {
        ...p,
        joined,
        currentWeek: joined ? 1 : 0,
        completedDays: joined ? {} : p.completedDays,
        enrolledCount: joined ? p.enrolledCount + 1 : Math.max(0, p.enrolledCount - 1),
      };
    });
    return { ok: true };
  };

  // Toggles one day's complete/pending state for a given week. Marking (not unmarking) the
  // last remaining day of the athlete's *current* pending week auto-advances currentWeek —
  // completing a preview week ahead of or behind where they actually are doesn't move
  // anything, since only the live pending week drives progress. totalDaysInWeek is passed in
  // by the caller (via getDaysForWeek) rather than recomputed here, since the fallback
  // generic day count depends on program.sessionsPerWeek parsing that already lives there.
  const toggleDayComplete = (id, weekNumber, dayNumber, totalDaysInWeek) => {
    update(id, (p) => {
      const existing = new Set(p.completedDays?.[weekNumber] || []);
      const wasComplete = existing.has(dayNumber);
      if (wasComplete) existing.delete(dayNumber);
      else existing.add(dayNumber);
      const completedDays = { ...(p.completedDays || {}), [weekNumber]: Array.from(existing) };

      const justFinishedCurrentWeek = !wasComplete && existing.size >= totalDaysInWeek && weekNumber === p.currentWeek;
      const currentWeek = justFinishedCurrentWeek ? Math.min(p.currentWeek + 1, p.duration) : p.currentWeek;

      return { ...p, completedDays, currentWeek };
    });
  };

  const updateEnrolledLevel = (id, level) => update(id, (p) => ({ ...p, enrolledLevel: level }));

  // Agency focus (Police / DPS Trooper / Border Patrol) is just a phase-emphasis tag, not
  // tied to progress, so unlike level changes it never needs a confirm or a progress reset.
  const updateEnrolledFocus = (id, focus) => update(id, (p) => ({ ...p, enrolledFocus: focus }));

  // Re-enrolls the same program at a new level, restarting progress and resetting the
  // rounds-at-level counter. Only ever touches the one program record by id, so it never
  // affects any other program's enrollment. hasCompletedLevel is explicitly kept true (a
  // one-way ratchet) so the card-level "Completed" badge never disappears just because a
  // fresh cycle started.
  const levelUpProgram = (id, nextLevel) =>
    update(id, (p) => ({
      ...p,
      enrolledLevel: nextLevel,
      joined: true,
      currentWeek: 1,
      completedDays: {},
      roundsCompletedAtLevel: 0,
      hasCompletedLevel: true,
    }));

  // Re-enrolls the same program at the *same* level for a fresh 3-month block, bumping
  // the completed-rounds count so a second completion at this level offers Level Up.
  const continueProgram = (id) =>
    update(id, (p) => ({
      ...p,
      joined: true,
      currentWeek: 1,
      completedDays: {},
      roundsCompletedAtLevel: (p.roundsCompletedAtLevel || 0) + 1,
      hasCompletedLevel: true,
    }));

  // Adds a brand-new program (e.g. from a spreadsheet import) wholesale — the caller is
  // responsible for the full shape (see app/lib/programsData.js). Not saved anywhere yet.
  const createProgram = (program) => apply([...programsRef.current, program]);

  // Overwrites an existing program's weeks/duration/sessionsPerWeek in place — used when a
  // trainer re-uploads a revised spreadsheet for a program that already exists. Everything
  // else about the program (title, category, coach, enrollment state) is untouched.
  const overwriteProgramWeeks = (id, { weeks, duration, sessionsPerWeek }) =>
    apply(programsRef.current.map((p) => (p.id === id ? { ...p, weeks, duration, sessionsPerWeek } : p)));

  return (
    <ProgramsContext.Provider
      value={{
        programs,
        toggleEnroll,
        updateEnrolledLevel,
        updateEnrolledFocus,
        levelUpProgram,
        continueProgram,
        toggleDayComplete,
        createProgram,
        overwriteProgramWeeks,
      }}
    >
      {children}
    </ProgramsContext.Provider>
  );
}

export function usePrograms() {
  const ctx = useContext(ProgramsContext);
  if (!ctx) {
    throw new Error("usePrograms must be used within a ProgramsProvider");
  }
  return ctx;
}
