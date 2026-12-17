"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { programs as initialPrograms, getActiveWeeks, getDaysForWeek } from "@/app/lib/programsData";
import { useAuth } from "@/app/lib/AuthContext";
import { supabase } from "@/app/lib/supabase";
import { withUploadedContent } from "@/app/lib/programUpload";
import {
  ENROLLMENT_DEFAULTS,
  loadEnrolledCounts,
  loadEnrollments,
  pickEnrollment,
  saveEnrollment,
} from "@/app/lib/programProgress";

const ProgramsContext = createContext(null);

// Each member's enrollment and progress per program (level, focus, current week and day,
// completed days and exercises, start and completion dates) is saved to Supabase after every
// change (app/lib/programProgress.js) and loaded back on sign-in, so it survives refreshes,
// logging out and switching devices. Until the program_enrollments migration is run, progress
// lasts for the current session only.

const RETRY_MS = 2000;

// Workouts from CSV uploads (Admin > Upload), or [] before the first upload or until the
// program_sheet_sync migration is run (then the built-in workouts show).
async function loadUploadedContent() {
  try {
    const { data, error } = await supabase.from("program_sheet_content").select("program_id, level_key, content");
    if (error) return null;
    return data || [];
  } catch {
    return null;
  }
}

// The next day to do in the member's current week (the first one not checked off).
function currentDayOf(p) {
  const week = getActiveWeeks(p).find((w) => w.week === p.currentWeek);
  if (!week) return 1;
  const done = new Set(p.completedDays?.[p.currentWeek] || []);
  const next = getDaysForWeek(p, week).find((d) => !done.has(d.day));
  return Math.min(Math.max(next?.day ?? 1, 1), 7);
}

// Saves one program's progress for the signed-in member. `updatedAt` only ever grows, so the
// database can always tell the newest save. One retry on failure, with whatever the program
// looks like by then (only if nothing newer was sent meanwhile).
async function saveToServer(program, refs, attempt = 1) {
  const { userIdRef, lastChangeRef, programsRef, mergeSaved, storageRef } = refs;
  const userId = userIdRef.current;
  if (!userId || storageRef.current === "unavailable") return;
  const updatedAt = Math.max(Date.now(), (lastChangeRef.current[program.id] || 0) + 1);
  lastChangeRef.current[program.id] = updatedAt;
  const result = await saveEnrollment(userId, program.id, pickEnrollment(program), updatedAt);
  if (userIdRef.current !== userId) return;
  if (result.status === "unavailable") {
    storageRef.current = "unavailable";
    return;
  }
  if (result.status === "ok") {
    // Another device saved something newer: show that instead.
    if (result.saved.updatedAt > updatedAt) {
      lastChangeRef.current[program.id] = result.saved.updatedAt;
      mergeSaved(program.id, pickEnrollment(result.saved));
    }
    return;
  }
  if (attempt === 1 && lastChangeRef.current[program.id] === updatedAt) {
    setTimeout(() => {
      const latest = programsRef.current.find((p) => p.id === program.id);
      if (latest && lastChangeRef.current[program.id] === updatedAt) saveToServer(latest, refs, 2);
    }, RETRY_MS);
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
  // "unavailable" once we know the program_enrollments table doesn't exist yet: then progress
  // stays in this session only and nothing is sent.
  const storageRef = useRef("unknown");

  const apply = useCallback((list) => {
    programsRef.current = list;
    setPrograms(list);
  }, []);

  const mergeSaved = useCallback(
    (id, fields) => apply(programsRef.current.map((p) => (p.id === id ? { ...p, ...fields } : p))),
    [apply]
  );

  // Uploaded workouts replace only weeks/levels/duration, never enrollment or progress.
  const reloadUploadedContent = useCallback(async () => {
    const rows = await loadUploadedContent();
    if (!rows) return;
    apply(programsRef.current.map((p) => withUploadedContent(p, rows)));
  }, [apply]);

  // True once the first load of uploaded workouts has finished (found or not), so the admin
  // editor never edits the built-in workouts by mistake while saved ones are still loading.
  const [contentReady, setContentReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadUploadedContent().then((rows) => {
      if (cancelled) return;
      if (rows?.length) apply(programsRef.current.map((p) => withUploadedContent(p, rows)));
      setContentReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [apply]);

  // Load real enrolled counts, and the signed-in member's saved progress (or clear it on sign-out).
  useEffect(() => {
    if (initializing) return;
    const userId = user?.id ?? null;
    userIdRef.current = userId;
    lastChangeRef.current = {};
    storageRef.current = "unknown";
    let cancelled = false;
    (async () => {
      const [counts, saved] = await Promise.all([
        loadEnrolledCounts(),
        userId ? loadEnrollments(userId) : Promise.resolve({ status: "ok", byProgram: {} }),
      ]);
      if (cancelled) return;
      if (saved.status === "unavailable") storageRef.current = "unavailable";
      const byProgram = saved.byProgram || {};
      apply(
        programsRef.current.map((p) => {
          const next = { ...p, enrolledCount: counts[p.id] ?? 0 };
          if (!userId) return { ...next, ...ENROLLMENT_DEFAULTS };
          const mine = byProgram[p.id];
          // A change made on this device while loading wins over what was saved before it.
          if (!mine || (lastChangeRef.current[p.id] || 0) > mine.updatedAt) return next;
          return { ...next, ...pickEnrollment(mine) };
        })
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, initializing, apply]);

  const save = (program) => saveToServer(program, { userIdRef, lastChangeRef, programsRef, mergeSaved, storageRef });

  // Changes one program's record and saves it.
  const update = (id, fn) => {
    const current = programsRef.current.find((p) => p.id === id);
    if (!current) return;
    const changed = fn(current);
    const next = { ...changed, currentDay: currentDayOf(changed) };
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
        completedExercises: joined ? {} : p.completedExercises,
        startedAt: joined ? new Date().toISOString() : p.startedAt,
        completedAt: joined ? null : p.completedAt,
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
      const finishedProgram = justFinishedCurrentWeek && p.currentWeek >= p.duration;
      const currentWeek = justFinishedCurrentWeek && !finishedProgram ? p.currentWeek + 1 : p.currentWeek;
      // Finishing the last day of the last week completes the program (the repeat / level-up
      // prompt and the "Completed" badge). Unchecking a day of that week undoes it.
      let { completedAt, hasCompletedLevel } = p;
      if (finishedProgram) {
        completedAt = new Date().toISOString();
        hasCompletedLevel = true;
      } else if (wasComplete && completedAt && weekNumber === p.duration) {
        completedAt = null;
      }

      return { ...p, completedDays, currentWeek, completedAt, hasCompletedLevel };
    });
  };

  // Checks an exercise off (or back on) for a day. `exerciseKey` is "<section>:<index>", e.g.
  // "exercises:0" (ExerciseBreakdown.js). Days are still completed with their own check.
  const toggleExerciseComplete = (id, weekNumber, dayNumber, exerciseKey) => {
    update(id, (p) => {
      const slot = `${weekNumber}:${dayNumber}`;
      const done = new Set(p.completedExercises?.[slot] || []);
      if (done.has(exerciseKey)) done.delete(exerciseKey);
      else done.add(exerciseKey);
      const completedExercises = { ...(p.completedExercises || {}) };
      if (done.size) completedExercises[slot] = Array.from(done);
      else delete completedExercises[slot];
      return { ...p, completedExercises };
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
      completedExercises: {},
      startedAt: new Date().toISOString(),
      completedAt: null,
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
      completedExercises: {},
      startedAt: new Date().toISOString(),
      completedAt: null,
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
        toggleExerciseComplete,
        createProgram,
        overwriteProgramWeeks,
        reloadUploadedContent,
        contentReady,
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
