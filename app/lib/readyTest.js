// The Kairos Ready Test: a personal fitness test for every member (also listed in Safety Prep).
// No "use client": the server and the app share it.
//
// Events (by default: 1.5-Mile Run, Push-Ups in 1 minute, Sit-Ups in 1 minute, Pull-Ups max
// unbroken, 300m Sprint) are each scored 0–100 from the admin's scoring tables (by gender and age
// group), for a total out of 100 × the number of events (500 with five). Levels Bronze, Silver,
// Gold and Elite start at the admin's total cutoffs, with a badge for each. A retest is suggested
// every few months (retestDays), and the page shows the change between tests.
//
// Everything about the test (events, tables, cutoffs, retest gap) is set in Admin > Kairos Ready
// and saved in challenge_templates "kairos_ready" (migration 20270111000000_…). No scores or
// cutoffs are written here: until they're entered, results are kept and scored once they are.
import { cleanYouTubeUrl } from "@/app/lib/guideVideos";
import { EXERCISES, MEASURES, exerciseFor, meets, rowFor } from "@/app/lib/safetyPrep";

export const READY_KEY = "kairos_ready";
export const READY_NAME = "Kairos Ready Test";
export const READY_URL = "/kairos-ready";
export const READY_MAX_POINTS = 100; // per event
export const READY_LIMITS = { events: 10, tables: 30, rows: 101 };
export const READY_MAX_ATTEMPTS = 100;

export const READY_LEVELS = [
  { key: "bronze", name: "Bronze" },
  { key: "silver", name: "Silver" },
  { key: "gold", name: "Gold" },
  { key: "elite", name: "Elite" },
];

const DEFAULT_EVENTS = [
  { key: "run", exercise: "run-1.5mi" },
  { key: "pushups", exercise: "pushups-1min" },
  { key: "situps", exercise: "situps-1min" },
  { key: "pullups", exercise: "pullups-max" },
  { key: "sprint", exercise: "sprint-300m" },
];

const text = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const slugOf = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
const numOrNull = (v, min, max) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
};
const SEXES = ["any", "male", "female"];

// A scoring table: { sex, ageMin, ageMax, rows: [{ value, points 0–100 }] }. A result at least as
// good as a row's value scores its points (the best row it reaches).
function cleanTable(raw) {
  const rows = (Array.isArray(raw?.rows) ? raw.rows : [])
    .map((r) => ({ value: numOrNull(r?.value, 0, 1_000_000), points: numOrNull(r?.points, 0, READY_MAX_POINTS) }))
    .filter((r) => r.value != null && r.points != null)
    .slice(0, READY_LIMITS.rows);
  if (!rows.length) return null;
  return { sex: SEXES.includes(raw?.sex) ? raw.sex : "any", ageMin: numOrNull(raw?.ageMin, 0, 120), ageMax: numOrNull(raw?.ageMax, 0, 120), rows };
}

function cleanEvent(raw, i) {
  const ex = exerciseFor(raw?.exercise) || exerciseFor("custom");
  const custom = ex.key === "custom";
  const measure = custom ? (MEASURES.includes(raw?.measure) && raw.measure !== "pass" ? raw.measure : "reps") : ex.measure;
  return {
    key: slugOf(raw?.key) || `event-${i + 1}`,
    exercise: ex.key,
    label: text(raw?.label, 60) || (custom ? "Event" : ex.name),
    measure,
    better: custom ? (raw?.better === "lower" ? "lower" : "higher") : ex.better,
    notes: text(raw?.notes, 300),
    tables: (Array.isArray(raw?.tables) ? raw.tables : []).map(cleanTable).filter(Boolean).slice(0, READY_LIMITS.tables),
  };
}

export function cleanReadyConfig(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const events = [];
  for (const [i, e] of (Array.isArray(r.events) && r.events.length ? r.events : DEFAULT_EVENTS).slice(0, READY_LIMITS.events).entries()) {
    const clean = cleanEvent(e, i);
    while (events.some((x) => x.key === clean.key)) clean.key = `${clean.key}-${i + 1}`;
    events.push(clean);
  }
  // Saved as { bronze: min, ... }; the admin page sends [{ key, min }].
  const cutoffs = Array.isArray(r.levels)
    ? Object.fromEntries(r.levels.map((l) => [l?.key, l?.min]))
    : r.levels && typeof r.levels === "object"
      ? r.levels
      : {};
  const levels = READY_LEVELS.map((l) => ({ ...l, min: numOrNull(cutoffs[l.key], 0, READY_MAX_POINTS * READY_LIMITS.events) }));
  const days = Math.round(Number(r.retestDays));
  return {
    events,
    levels,
    retestDays: Number.isFinite(days) && days >= 14 && days <= 365 ? days : 90,
    intro: text(r.intro, 600),
    guideVideoUrl: cleanYouTubeUrl(r.guideVideoUrl),
  };
}

// What's saved: levels as { bronze: min, ... } (the names are fixed).
export function saveableReadyConfig(cfg) {
  const clean = cleanReadyConfig(cfg);
  return { ...clean, levels: Object.fromEntries(clean.levels.map((l) => [l.key, l.min])) };
}

const config = cleanReadyConfig({});
export function applyReadyConfig(raw) {
  Object.assign(config, cleanReadyConfig(raw && Object.keys(raw).length ? raw : {}));
}
export const readyConfig = () => config;

export const readyMax = (cfg = config) => cfg.events.length * READY_MAX_POINTS;

// One event's score: { value, points (0–100 or null), table }.
export function scoreReadyEvent(event, value, group) {
  const has = value != null && Number.isFinite(Number(value));
  const table = rowFor(event.tables, group);
  if (!has) return { value: null, points: null, table };
  if (!table) return { value, points: null, table: null };
  const earned = table.rows.filter((r) => meets(event.better, value, r.value)).map((r) => r.points);
  return { value, points: earned.length ? Math.max(...earned) : 0, table };
}

// The level a total reaches (cutoffs set by the admin), or null.
export function levelFor(total, cfg = config) {
  let reached = null;
  for (const l of cfg.levels) if (l.min != null && total >= l.min) reached = l;
  return reached;
}

// A test: { events, total, max, complete (every event scored), level (complete tests only) }.
export function scoreReadyTest(results, group, cfg = config) {
  const events = cfg.events.map((e) => ({ event: e, ...scoreReadyEvent(e, results?.[e.key], group) }));
  const total = events.reduce((t, e) => t + (e.points || 0), 0);
  const complete = events.length > 0 && events.every((e) => e.points != null);
  return { events, total, max: readyMax(cfg), complete, level: complete ? levelFor(total, cfg) : null };
}

// Has the admin entered a table for every event, for this member's group?
export const scoringReady = (group, cfg = config) => cfg.events.length > 0 && cfg.events.every((e) => rowFor(e.tables, group));

// The level badges earned by a member's tests: reaching a level earns it and the ones below.
export function readyBadges(attempts, group, cfg = config) {
  const out = new Set();
  for (const a of attempts || []) {
    const level = scoreReadyTest(a.results, group, cfg).level;
    if (!level) continue;
    for (const l of cfg.levels) {
      out.add(l.key);
      if (l.key === level.key) break;
    }
  }
  return cfg.levels.filter((l) => out.has(l.key)).map((l) => l.key);
}

export const readyBadgeTitle = (key) => `${READY_NAME} — ${READY_LEVELS.find((l) => l.key === key)?.name || key}`;

// The next suggested test day: the last test's day + retestDays (YYYY-MM-DD), or null.
export function nextRetest(attempts, cfg = config) {
  const last = [...(attempts || [])].map((a) => a.date).sort().pop();
  if (!last) return null;
  const [y, m, d] = last.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + cfg.retestDays));
  return next.toISOString().slice(0, 10);
}

export const READY_EXERCISES = EXERCISES.filter((e) => e.measure !== "pass");
