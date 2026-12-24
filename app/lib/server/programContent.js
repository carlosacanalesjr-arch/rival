// Program workouts as members see them: built-in (programsData.js), replaced per program and level
// by Admin > Upload (CSV) and Admin > Programs (the day editor). Both write program_sheet_content
// through apply_program_sheet_sync (20261226000000_program_sheet_sync.sql), so every change is in
// the same log and the latest one can be undone from Admin > Upload.

import { cleanYouTubeUrl } from "@/app/lib/guideVideos";
import {
  FLAT_LEVEL_KEY,
  editableLevelKeys,
  levelKeyLabel,
  parentLevelKey,
  programs as builtInPrograms,
} from "@/app/lib/programsData";
import { currentWeeks, diffWeeks, summarizePlan } from "@/app/lib/programUpload";

const MISSING = new Set(["PGRST205", "42P01", "PGRST202", "42883"]);
export const isMissing = (error) =>
  Boolean(error && (MISSING.has(error.code) || /does not exist|schema cache/i.test(error.message || "")));
export const RUN_MIGRATION = "Run supabase/migrations/20261226000000_program_sheet_sync.sql in Supabase first (SQL Editor).";

// Map "<programId>|<levelKey>" -> content (+ updatedAt per key in `updated`).
export async function loadUploaded(db, programId = null) {
  let query = db.from("program_sheet_content").select("program_id, level_key, content, updated_at");
  if (programId) query = query.eq("program_id", programId);
  const { data, error } = await query;
  if (error) {
    if (isMissing(error)) return { storage: "unavailable", uploaded: new Map(), updated: new Map() };
    throw new Error(error.message);
  }
  return {
    storage: "ok",
    uploaded: new Map(data.map((r) => [`${r.program_id}|${r.level_key}`, r.content])),
    updated: new Map(data.map((r) => [`${r.program_id}|${r.level_key}`, r.updated_at])),
  };
}

export class EditError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function findEditableProgram(programId, levelKey) {
  const program = builtInPrograms.find((p) => p.id === programId && p.kind !== "pilates");
  if (!program) throw new EditError("Program not found", 404);
  if (levelKey !== undefined && !editableLevelKeys(program).includes(levelKey)) {
    throw new EditError(`${program.title} has no level "${levelKey}"`);
  }
  return program;
}

// ---- Cleaning what the editor sends ------------------------------------------------------------

const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const isWebLink = (v) => /^https?:\/\/\S+$/i.test(v);

function cleanItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = text(raw.name, 120);
  if (!name) return null;
  const item = { name };
  const sets = Number(raw.sets);
  if (Number.isInteger(sets) && sets >= 1 && sets <= 99) item.sets = sets;
  for (const key of ["reps", "duration", "intensity", "rest"]) {
    const v = text(raw[key], 120);
    if (v) item[key] = v;
  }
  const notes = text(raw.notes, 1000);
  if (notes) item.notes = notes;
  for (const key of ["videoUrl", "imageUrl"]) {
    const v = text(raw[key], 500);
    if (v && isWebLink(v)) item[key] = v;
  }
  return item;
}

const SECTIONS = ["warmup", "exercises", "cooldown"];

function cleanDay(day, raw, existing) {
  const out = { day };
  const label = text(raw?.label, 120);
  if (label) out.label = label;
  // Guide video (YouTube only, app/lib/guideVideos.js).
  if (raw?.guideVideoUrl && !cleanYouTubeUrl(raw.guideVideoUrl)) throw new EditError("The guide video has to be a YouTube video link.");
  const guide = cleanYouTubeUrl(raw?.guideVideoUrl);
  if (guide) out.guideVideoUrl = guide;
  // The editor doesn't edit equipment (the CSV does): keep what the day had.
  if (Array.isArray(existing?.equipment) && existing.equipment.length) out.equipment = existing.equipment;
  for (const section of SECTIONS) {
    const items = Array.isArray(raw?.[section]) ? raw[section] : [];
    if (items.length > 60) throw new EditError("At most 60 exercises per section");
    out[section] = items.map(cleanItem).filter(Boolean);
  }
  return out;
}

const copy = (v) => JSON.parse(JSON.stringify(v ?? null));

// ---- Building a change ---------------------------------------------------------------------------

// One change for apply_program_sheet_sync, plus the log summary and title.
function change(program, levelKey, uploaded, afterWeeks, title) {
  const key = `${program.id}|${levelKey}`;
  const before = uploaded.get(key) || null;
  const beforeWeeks = currentWeeks(program, levelKey, uploaded);
  const after = afterWeeks ? { weeks: afterWeeks } : null;
  const afterSynced = new Map(uploaded);
  if (after) afterSynced.set(key, after);
  else afterSynced.delete(key);
  const diff = diffWeeks(beforeWeeks, currentWeeks(program, levelKey, afterSynced));
  const counts = {
    added: diff.days.filter((d) => d.kind === "added").length,
    changed: diff.days.filter((d) => d.kind === "changed").length,
    removed: diff.days.filter((d) => d.kind === "removed").length,
  };
  return {
    rpc: { program_id: program.id, level_key: levelKey, before, after },
    summary: summarizePlan({ changes: [{ programId: program.id, programTitle: program.title, levelKey, counts, diff }] }),
    title: `Editor: ${program.title} · ${levelKeyLabel(program, levelKey)}${title ? ` · ${title}` : ""}`,
    unchanged: JSON.stringify(before) === JSON.stringify(after),
  };
}

function weeksWithDay(program, levelKey, uploaded, week, day, makeDay) {
  const weeks = copy(currentWeeks(program, levelKey, uploaded));
  const w = weeks.find((x) => x.week === week);
  if (!w) throw new EditError(`Week ${week} not found`, 404);
  const days = Array.isArray(w.days) ? w.days : [];
  const existing = days.find((d) => d.day === day) || null;
  const nextDay = makeDay(existing);
  w.days = nextDay
    ? [...days.filter((d) => d.day !== day), nextDay].sort((a, b) => a.day - b.day)
    : days.filter((d) => d.day !== day);
  return weeks;
}

// Save one day of one level (the first edit gives the level its own copy of the workouts).
export function saveDayChange(program, levelKey, uploaded, week, day, rawContent) {
  const weeks = weeksWithDay(program, levelKey, uploaded, week, day, (existing) => cleanDay(day, rawContent, existing));
  return change(program, levelKey, uploaded, weeks, `Week ${week} Day ${day}`);
}

// Put one day back to what the level would show without its own version of that day: the shared
// workouts (or, for the shared/only level, the built-in ones).
export function revertDayChange(program, levelKey, uploaded, week, day) {
  const parent = parentLevelKey(levelKey);
  const source = parent
    ? currentWeeks(program, parent, uploaded)
    : currentWeeks(program, levelKey, new Map()); // built-in
  const sourceDay = source.find((w) => w.week === week)?.days?.find((d) => d.day === day) || null;
  const weeks = weeksWithDay(program, levelKey, uploaded, week, day, () => copy(sourceDay));
  return change(program, levelKey, uploaded, weeks, `Week ${week} Day ${day} reset`);
}

// Replace a level's workouts with a copy of another level's (as members of that level see them).
export function copyLevelChange(program, fromKey, toKey, uploaded) {
  if (fromKey === toKey) throw new EditError("Pick a different level to copy from");
  const weeks = copy(currentWeeks(program, fromKey, uploaded));
  if (!weeks.length) throw new EditError(`${levelKeyLabel(program, fromKey)} has no workouts to copy`);
  return change(program, toKey, uploaded, weeks, `copied from ${levelKeyLabel(program, fromKey)}`);
}

// Drop a level's own workouts so it uses the shared ones again (or the built-in ones).
export function removeOwnChange(program, levelKey, uploaded) {
  if (!uploaded.has(`${program.id}|${levelKey}`)) throw new EditError("This level has no workouts of its own", 409);
  return change(
    program,
    levelKey,
    uploaded,
    null,
    levelKey === FLAT_LEVEL_KEY ? "back to built-in workouts" : "uses the shared workouts again"
  );
}

export async function applyChange(db, c) {
  if (c.unchanged) return { ok: true, unchanged: true };
  const { data, error } = await db.rpc("apply_program_sheet_sync", {
    p_changes: [c.rpc],
    p_summary: c.summary,
    p_sheet_title: c.title,
  });
  if (error) {
    if (isMissing(error)) throw new EditError(RUN_MIGRATION, 503);
    if (/stale/.test(error.message)) throw new EditError("Someone else changed these workouts just now. Reload and try again.", 409);
    if (/not_trainer/.test(error.message)) throw new EditError("Forbidden", 403);
    console.error("Saving program workouts failed", error);
    throw new EditError("Couldn't save. Nothing was changed.", 500);
  }
  return { ok: true, syncId: data };
}
