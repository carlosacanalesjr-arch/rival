"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { FLAT_LEVEL_KEY, contentSourceKey, memberLevelKey } from "@/app/lib/programsData";
import {
  isPilatesContentKey,
  usePilatesStoreState,
  saveClassContent,
  deleteClassContent,
} from "@/app/lib/pilates/pilatesStore";

// Day content for the app. Program days come straight from the program (built-in workouts, or the
// ones saved by Admin > Upload / Admin > Programs in Supabase, merged in ProgramsContext), so
// every member sees the same thing. Pilates classes are edited and stored separately
// (pilatesStore). The localStorage store below only holds day edits made with the old editor,
// which saved on the trainer's own device and never reached members: the admin day editor shows
// them so they can be published or discarded.
const ExerciseContentContext = createContext(null);
const STORAGE_KEY = "rival_exercise_content_v1";

export { FLAT_LEVEL_KEY };

// The level key a day's exercise videos/images are attached to: the key whose workouts show (see
// contentSourceKey in programsData.js). Members: their own level and agency focus. The admin
// editor passes the level it's editing.
export function resolveLevelKey(program, explicitLevel) {
  if (!program) return FLAT_LEVEL_KEY;
  return contentSourceKey(program, explicitLevel || memberLevelKey(program));
}

export function buildDayKey(programId, levelKey, week, day) {
  return `${programId}:${levelKey}:${week}:${day}`;
}

let cachedRaw;
let cachedContent = {};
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
      cachedContent = raw ? JSON.parse(raw) : {};
    } catch {
      cachedContent = {};
    }
  }
  return cachedContent;
}

const EMPTY_CONTENT = {};
function getServerSnapshot() {
  return EMPTY_CONTENT;
}

function subscribe(callback) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function writeContent(nextContent) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextContent));
  } catch {
    // Storage full or unavailable — edits just won't survive a reload.
  }
  cachedRaw = undefined;
  listeners.forEach((listener) => listener());
}

// Drops this device's day-editor edits for the given programs, so the workouts just uploaded
// show instead of older local edits. Returns how many days were cleared.
export function clearLocalDayEdits(programIds) {
  const ids = new Set(programIds);
  const current = getSnapshot();
  const next = {};
  let cleared = 0;
  for (const [key, value] of Object.entries(current)) {
    if (ids.has(key.split(":")[0])) cleared++;
    else next[key] = value;
  }
  if (cleared) writeContent(next);
  return cleared;
}

export function ExerciseContentProvider({ children }) {
  const content = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setDayOverride = (key, dayContent) => {
    writeContent({ ...content, [key]: { ...dayContent, updatedAt: new Date().toISOString() } });
  };

  const clearDayOverride = (key) => {
    if (!(key in content)) return;
    const next = { ...content };
    delete next[key];
    writeContent(next);
  };

  const value = { getDayOverride: (key) => content[key], setDayOverride, clearDayOverride };

  return <ExerciseContentContext.Provider value={value}>{children}</ExerciseContentContext.Provider>;
}

function emptyDay() {
  return { warmup: [], exercises: [], cooldown: [] };
}

// A program day's content (read-only; the admin editor saves through /api/admin/program-content).
// `baseDay` is the day from the program's active weeks; `levelOverride` is the level the admin
// editor is showing.
export function useDayContent(program, week, day, baseDay, levelOverride) {
  const levelKey = resolveLevelKey(program, levelOverride);
  return { content: baseDay || emptyDay(), levelKey };
}

// An edit of this day saved by the old editor on this device only (never seen by members), or null.
export function useLegacyDayEdit(programId, levelKey, week, day) {
  const ctx = useContext(ExerciseContentContext);
  const key = buildDayKey(programId, levelKey, week, day);
  const edit = ctx?.getDayOverride(key) || null;
  return { edit, discard: () => ctx?.clearDayOverride(key) };
}

// Same read/write API for any content entry addressed by its own key. Pilates classes use
// this directly (key from pilatesClassKey); their entries also carry `focus` and `equipment`,
// which setDay/mutateSection keep because they spread the whole entry. Pilates entries are
// stored in Supabase instead of localStorage, so members see them (app/lib/pilates/pilatesStore.js).
export function useContentEntry(key, baseDay) {
  const ctx = useContext(ExerciseContentContext);
  const pilates = usePilatesStoreState();
  if (!ctx) {
    throw new Error("useContentEntry must be used within an ExerciseContentProvider");
  }

  const remote = isPilatesContentKey(key);
  const override = remote ? pilates.content[key] : ctx.getDayOverride(key);
  const content = override || baseDay || emptyDay();

  const setDay = remote
    ? (nextDayContent) => saveClassContent(key, { ...nextDayContent, updatedAt: new Date().toISOString() })
    : (nextDayContent) => ctx.setDayOverride(key, nextDayContent);
  const resetDay = remote ? () => deleteClassContent(key) : () => ctx.clearDayOverride(key);

  const mutateSection = (section, updater) => {
    const current = override || baseDay || emptyDay();
    setDay({ ...current, [section]: updater(current[section] || []) });
  };

  const addExercise = (section, item) => mutateSection(section, (items) => [...items, item]);

  // Full replace, not a merge — the editor always reconstructs a complete item from its
  // form, so merging would let cleared fields silently keep their old stale value.
  const updateExercise = (section, index, nextItem) =>
    mutateSection(section, (items) => items.map((it, i) => (i === index ? nextItem : it)));

  const removeExercise = (section, index) =>
    mutateSection(section, (items) => items.filter((_, i) => i !== index));

  return {
    content,
    isOverridden: Boolean(override),
    key,
    setDay,
    resetDay,
    addExercise,
    updateExercise,
    removeExercise,
  };
}
