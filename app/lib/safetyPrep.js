// Safety Prep: practice assessments for public-safety careers, all in one place. No "use client":
// the server and the app share it.
//
// The category (challengeCategories.js, behind its own launch switch) has three sections:
//   1. Fitness Challenges   monthly challenges in the test catalog (testCatalog.js, "sp-…" movements)
//   2. Agency Assessments   practice tests the admin sets up per agency (this file + Admin > Safety Prep)
//   3. Academy Readiness    badges (READINESS_BADGES), thresholds editable by the admin
//
// The admin's setup is saved in challenge_templates "safety_prep" (migration
// 20270110000000_safety_prep.sql). Until that's run, members see the agencies below with no
// events ("standards coming soon") and the default badge thresholds; saving in admin says to run it.
//
// No standards are written here: the admin enters and verifies every number (passing marks,
// points tables, time limits, cadences, weights) from the agency's official source.
// No agency logos, patches or seals anywhere: plain names and our own icons.

import { cleanYouTubeUrl } from "@/app/lib/guideVideos";

export const SAFETY_CATEGORY = "Safety Prep";
export const SAFETY_SLUG = "safety-prep";
export const SAFETY_HEADER = "Train with purpose. Prepare for your next career.";
export const DISCLAIMER = "Kairos practice standards, not official agency certifications. Always check the agency's official requirements.";
// CPAT events and the weighted stair climb.
export const LOADED_SAFETY_NOTE = "Build up weight gradually, and practice with supervision.";
export const SAFETY_SETTINGS_KEY = "safety_prep";
export const SAFETY_MIGRATION = "20270110000000_safety_prep.sql";

// ---------------------------------------------------------------------------------------------
// Exercises: what an assessment event can be. `challenge`: the Fitness Challenge with the same
// effort (its results count toward the badges). Measures:
//   time    seconds (better: lower for runs, rows and drags; higher for holds and paced tests)
//   reps    a count
//   meters  a distance
//   level   a beep-test level and shuttle, stored as level * 100 + shuttle (9 shuttle 4 = 904)
//   pass    completed (1) or not (0)
// ---------------------------------------------------------------------------------------------
export const EXERCISES = [
  { key: "run-1.5mi", name: "1.5-Mile Run", measure: "time", better: "lower", challenge: "t-sp-run-1-5mi" },
  { key: "run-2mi", name: "2-Mile Run", measure: "time", better: "lower", challenge: "t-sp-run-2mi" },
  { key: "sprint-300m", name: "300m Sprint", measure: "time", better: "lower", challenge: "t-sp-run-300m" },
  { key: "row-500m", name: "Row 500m", measure: "time", better: "lower", challenge: "t-sp-row-500m" },
  { key: "row-2000m", name: "Row 2,000m", measure: "time", better: "lower", challenge: "t-sp-row-2000m" },
  { key: "row-4min", name: "Row 4 Minutes", measure: "meters", better: "higher", challenge: "t-sp-row-4min" },
  { key: "pushups-1min", name: "Push-Ups (1 minute)", measure: "reps", better: "higher", challenge: "t-sp-pushups-1min" },
  { key: "pushups-2min", name: "Push-Ups (2 minutes)", measure: "reps", better: "higher", challenge: "t-sp-pushups-2min" },
  { key: "pushups-max", name: "Push-Ups (max unbroken)", measure: "reps", better: "higher", challenge: "t-sp-pushups-unbroken" },
  { key: "situps-1min", name: "Sit-Ups (1 minute)", measure: "reps", better: "higher", challenge: "t-sp-situps-1min" },
  { key: "situps-2min", name: "Sit-Ups (2 minutes)", measure: "reps", better: "higher", challenge: "t-sp-situps-2min" },
  { key: "pullups-max", name: "Strict Pull-Ups (max unbroken)", measure: "reps", better: "higher", challenge: "t-sp-pullups-unbroken" },
  { key: "plank", name: "Plank Hold", measure: "time", better: "higher", challenge: "t-sp-plank-hold" },
  { key: "beep-test", name: "20m Beep Test", measure: "level", better: "higher", challenge: "t-sp-beep-level" },
  { key: "step-test", name: "Step Test", measure: "time", better: "higher", challenge: "t-sp-step-5min", paced: true },
  { key: "stair-climb", name: "Weighted Stair Climb", measure: "time", better: "higher", challenge: "t-sp-stair-3min", paced: true, loaded: true },
  { key: "dummy-drag", name: "Dummy Drag", measure: "time", better: "lower", challenge: "t-sp-drag-time", loaded: true },
  { key: "equipment-carry", name: "Equipment Carry", measure: "time", better: "lower", challenge: "t-sp-carry-time", loaded: true },
  // Anything else the agency tests (a ladder raise, forcible entry…): the admin names it and picks
  // how it's measured.
  { key: "custom", name: "Other event", measure: null, better: null, challenge: null },
];
export const exerciseFor = (key) => EXERCISES.find((e) => e.key === key) || null;
export const MEASURES = ["time", "reps", "meters", "level", "pass"];

export const AGENCY_LEVELS = [
  { key: "federal", label: "Federal" },
  { key: "state", label: "State" },
  { key: "local", label: "Local department" },
  { key: "fire", label: "Fire service" },
];
export const STAGES = [
  { key: "pre-employment", label: "Pre-employment" },
  { key: "academy", label: "Academy graduation" },
];
export const SCORING = [
  { key: "pass-fail", label: "Pass / fail per event" },
  { key: "points", label: "Points tables (total to pass)" },
];

// The agencies to start with: names and the kind of test only. The admin adds the events and
// standards (and any local department, e.g. a city police department or a county sheriff's office).
const assessment = (key, name, scoring = "pass-fail", extra = {}) => ({ key, name, stage: "pre-employment", scoring, ...extra });
export const DEFAULT_AGENCIES = [
  { key: "border-patrol-agent", name: "Border Patrol Agent", level: "federal", assessments: [assessment("fitness-test", "Fitness test")] },
  { key: "cbp-officer", name: "CBP Officer", level: "federal", assessments: [assessment("fitness-test", "Fitness test")] },
  { key: "fbi-special-agent", name: "FBI Special Agent", level: "federal", assessments: [assessment("pft", "Physical Fitness Test", "points")] },
  { key: "texas-dps-trooper", name: "Texas DPS Trooper", level: "state", area: "Texas", assessments: [assessment("fitness-test", "Fitness test")] },
  {
    key: "firefighter-cpat",
    name: "Firefighter CPAT",
    level: "fire",
    practiceOnly: true,
    assessments: [assessment("cpat", "CPAT practice", "pass-fail", { practiceOnly: true })],
  },
];

// Academy Readiness badges. `threshold`: the admin-editable number (in DEFAULT_THRESHOLDS).
export const DEFAULT_THRESHOLDS = { pushup25: 25, pushup50: 50, core50: 50, stepReady: 300, sub12: 720, sub10: 600, multiAgency: 3 };
export const THRESHOLD_FIELDS = [
  { key: "pushup25", label: "Push-Up (first) · push-ups in 60 s", measure: "reps" },
  { key: "pushup50", label: "Push-Up (second) · push-ups in 60 s", measure: "reps" },
  { key: "core50", label: "Core · sit-ups in 60 s", measure: "reps" },
  { key: "stepReady", label: "Step Test Ready · seconds kept on cadence", measure: "time" },
  { key: "sub12", label: "Sub (first) · 1.5-mile time under", measure: "time" },
  { key: "sub10", label: "Sub (second) · 1.5-mile time under", measure: "time" },
  { key: "multiAgency", label: "Multi-Agency Ready · agencies", measure: "reps" },
];

const minutes = (s) => (s % 60 ? formatClock(s) : String(s / 60));
export function readinessBadges(t = DEFAULT_THRESHOLDS) {
  return [
    { key: "first-assessment", title: "First Assessment", detail: "Log your first practice assessment." },
    { key: "pushup-25", title: `Push-Up ${t.pushup25}`, detail: `${t.pushup25} push-ups in 60 seconds.`, exercise: "pushups-1min", min: t.pushup25 },
    { key: "pushup-50", title: `Push-Up ${t.pushup50}`, detail: `${t.pushup50} push-ups in 60 seconds.`, exercise: "pushups-1min", min: t.pushup50 },
    { key: "core-50", title: `Core ${t.core50}`, detail: `${t.core50} sit-ups in 60 seconds.`, exercise: "situps-1min", min: t.core50 },
    { key: "step-ready", title: "Step Test Ready", detail: `Keep the step test cadence for ${formatClock(t.stepReady)}.`, exercise: "step-test", min: t.stepReady },
    { key: "sub-12", title: `Sub-${minutes(t.sub12)}`, detail: `1.5 miles in under ${formatClock(t.sub12)}.`, exercise: "run-1.5mi", under: t.sub12 },
    { key: "sub-10", title: `Sub-${minutes(t.sub10)}`, detail: `1.5 miles in under ${formatClock(t.sub10)}.`, exercise: "run-1.5mi", under: t.sub10 },
    { key: "academy-ready", title: "Academy Ready", detail: "Meet every standard for an agency you follow." },
    { key: "multi-agency", title: "Multi-Agency Ready", detail: `Meet the standards for ${t.multiAgency} agencies.` },
  ];
}

// ---------------------------------------------------------------------------------------------
// Formatting and parsing.
// ---------------------------------------------------------------------------------------------
export function formatClock(seconds) {
  const s = Math.round(Number(seconds) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export const formatLevel = (v) => `Level ${Math.floor(v / 100)}, shuttle ${v % 100}`;

// "9.4", "9-4", "9/4" or "9 4" -> 904 (level 9, shuttle 4); "9" -> 900. Levels 1–21, shuttles 0–16.
export function parseLevel(text) {
  const m = String(text || "").trim().match(/^(\d{1,2})(?:\s*[.\-/ ]\s*(\d{1,2}))?$/);
  if (!m) return null;
  const level = Number(m[1]);
  const shuttle = m[2] == null ? 0 : Number(m[2]);
  if (level < 1 || level > 21 || shuttle > 16) return null;
  return level * 100 + shuttle;
}

// "12:34", "1:02:03" or "754" -> seconds.
export function parseClock(text) {
  const parts = String(text || "").trim().split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d)?$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.length > 1 && nums.slice(1).some((n) => n >= 60)) return null;
  const s = nums.reduce((t, n) => t * 60 + n, 0);
  return s > 0 ? Math.round(s * 10) / 10 : null;
}

export function formatMeasure(measure, value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  switch (measure) {
    case "time":
      return formatClock(value);
    case "reps":
      return `${value} reps`;
    case "meters":
      return `${Number(value).toLocaleString("en-US")} m`;
    case "level":
      return formatLevel(value);
    case "pass":
      return value ? "Completed" : "Not completed";
    default:
      return String(value);
  }
}

// What the member types for a measure ("time": m:ss).
export function parseMeasure(measure, text) {
  if (measure === "time") return parseClock(text);
  if (measure === "level") return parseLevel(text);
  if (measure === "pass") return text === "1" || text === true ? 1 : text === "0" || text === false ? 0 : null;
  const n = Number(String(text || "").trim().replace(/,/g, ""));
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : null;
}

// ---------------------------------------------------------------------------------------------
// The admin's setup, cleaned (what's saved, and what members get).
// ---------------------------------------------------------------------------------------------
const text = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const slugOf = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
const numOrNull = (v, min, max) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const httpsUrl = (v) => {
  const s = text(v, 500);
  return /^https:\/\/[^\s]+$/i.test(s) ? s : "";
};

export const LIMITS = { agencies: 40, assessments: 6, events: 12, standards: 30, tableRows: 60 };
const SEXES = ["any", "male", "female"];

// One passing mark: { sex: any|male|female, ageMin, ageMax, value } (value in the event's measure).
function cleanStandard(raw) {
  const value = numOrNull(raw?.value, 0, 1_000_000);
  if (value == null) return null;
  return {
    sex: SEXES.includes(raw?.sex) ? raw.sex : "any",
    ageMin: numOrNull(raw?.ageMin, 0, 120),
    ageMax: numOrNull(raw?.ageMax, 0, 120),
    value,
  };
}

// One points table: { sex, ageMin, ageMax, rows: [{ value, points }] } (a result at least as good as
// `value` scores `points`).
function cleanTable(raw) {
  const rows = (Array.isArray(raw?.rows) ? raw.rows : [])
    .map((r) => ({ value: numOrNull(r?.value, 0, 1_000_000), points: numOrNull(r?.points, -100, 1000) }))
    .filter((r) => r.value != null && r.points != null)
    .slice(0, LIMITS.tableRows);
  if (!rows.length) return null;
  return { sex: SEXES.includes(raw?.sex) ? raw.sex : "any", ageMin: numOrNull(raw?.ageMin, 0, 120), ageMax: numOrNull(raw?.ageMax, 0, 120), rows };
}

function cleanEvent(raw, i) {
  const ex = exerciseFor(raw?.exercise) || exerciseFor("custom");
  const custom = ex.key === "custom";
  const measure = custom ? (MEASURES.includes(raw?.measure) ? raw.measure : "reps") : ex.measure;
  const better = custom ? (raw?.better === "lower" ? "lower" : "higher") : ex.better;
  return {
    key: slugOf(raw?.key) || `event-${i + 1}`,
    exercise: ex.key,
    label: text(raw?.label, 60) || (custom ? "Event" : ex.name),
    measure,
    better: measure === "pass" ? "higher" : better,
    timeLimitSeconds: numOrNull(raw?.timeLimitSeconds, 1, 7200),
    restSeconds: numOrNull(raw?.restSeconds, 0, 7200),
    equipment: text(raw?.equipment, 200),
    // Step test / stair climb: the beat to keep (steps or beats per minute), the step height.
    cadence: numOrNull(raw?.cadence, 10, 240),
    stepHeight: text(raw?.stepHeight, 40),
    weight: text(raw?.weight, 60),
    demoVideoUrl: httpsUrl(raw?.demoVideoUrl),
    notes: text(raw?.notes, 400),
    standards: (Array.isArray(raw?.standards) ? raw.standards : []).map(cleanStandard).filter(Boolean).slice(0, LIMITS.standards),
    pointsTables: (Array.isArray(raw?.pointsTables) ? raw.pointsTables : []).map(cleanTable).filter(Boolean).slice(0, LIMITS.standards),
    // Points scoring: the fewest points this event can score and still pass (null: any).
    minPoints: numOrNull(raw?.minPoints, -100, 1000),
  };
}

function cleanAssessment(raw, i) {
  const events = [];
  for (const [j, e] of (Array.isArray(raw?.events) ? raw.events : []).slice(0, LIMITS.events).entries()) {
    const clean = cleanEvent(e, j);
    while (events.some((x) => x.key === clean.key)) clean.key = `${clean.key}-${j + 1}`;
    events.push(clean);
  }
  return {
    key: slugOf(raw?.key || raw?.name) || `assessment-${i + 1}`,
    name: text(raw?.name, 80) || "Fitness test",
    stage: STAGES.some((s) => s.key === raw?.stage) ? raw.stage : "pre-employment",
    scoring: raw?.scoring === "points" ? "points" : "pass-fail",
    passPoints: numOrNull(raw?.passPoints, -1000, 10000),
    practiceOnly: Boolean(raw?.practiceOnly),
    sourceUrl: httpsUrl(raw?.sourceUrl),
    sourceName: text(raw?.sourceName, 80),
    lastVerified: DAY.test(raw?.lastVerified || "") ? raw.lastVerified : "",
    notes: text(raw?.notes, 1000),
    // Guide video (YouTube only, app/lib/guideVideos.js).
    guideVideoUrl: cleanYouTubeUrl(raw?.guideVideoUrl),
    events,
  };
}

function cleanAgency(raw, i) {
  const assessments = [];
  for (const [j, a] of (Array.isArray(raw?.assessments) ? raw.assessments : []).slice(0, LIMITS.assessments).entries()) {
    const clean = cleanAssessment(a, j);
    if (!assessments.some((x) => x.key === clean.key)) assessments.push(clean);
  }
  return {
    key: slugOf(raw?.key || raw?.name) || `agency-${i + 1}`,
    name: text(raw?.name, 80) || "Agency",
    level: AGENCY_LEVELS.some((l) => l.key === raw?.level) ? raw.level : "local",
    // Where a local or state department is (e.g. "Laredo, TX").
    area: text(raw?.area, 60),
    practiceOnly: Boolean(raw?.practiceOnly),
    hidden: Boolean(raw?.hidden),
    assessments,
  };
}

export function cleanSafetyConfig(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const agencies = [];
  for (const [i, a] of (Array.isArray(r.agencies) ? r.agencies : DEFAULT_AGENCIES).slice(0, LIMITS.agencies).entries()) {
    const clean = cleanAgency(a, i);
    if (!agencies.some((x) => x.key === clean.key)) agencies.push(clean);
  }
  const t = r.thresholds && typeof r.thresholds === "object" ? r.thresholds : {};
  const thresholds = Object.fromEntries(
    Object.entries(DEFAULT_THRESHOLDS).map(([k, d]) => {
      const n = Math.round(Number(t[k]));
      return [k, Number.isFinite(n) && n > 0 && n <= 10000 ? n : d];
    })
  );
  const s = r.stepTest && typeof r.stepTest === "object" ? r.stepTest : {};
  return {
    agencies,
    thresholds,
    // The Step Test challenge's metronome and instructions (an agency's step test event can set its own).
    stepTest: {
      cadence: numOrNull(s.cadence, 10, 240),
      stepHeight: text(s.stepHeight, 40),
      demoVideoUrl: httpsUrl(s.demoVideoUrl),
      instructions: text(s.instructions, 1000),
    },
  };
}

const config = cleanSafetyConfig({});

// Applied wherever definitions load (ChallengesContext.js, server customChallengeStore.js).
export function applySafetyConfig(raw) {
  Object.assign(config, cleanSafetyConfig(raw && Object.keys(raw).length ? raw : {}));
}
export const safetyConfig = () => config;
export const visibleAgencies = (cfg = config) => cfg.agencies.filter((a) => !a.hidden);
export const getAgency = (key, cfg = config) => cfg.agencies.find((a) => a.key === key) || null;

// ---------------------------------------------------------------------------------------------
// Standards and scoring. `group`: { sex: "male" | "female" | null, age: number | null }.
// ---------------------------------------------------------------------------------------------
const fits = (row, group) =>
  (row.sex === "any" || row.sex === group?.sex) &&
  (row.ageMin == null || (group?.age != null && group.age >= row.ageMin)) &&
  (row.ageMax == null || (group?.age != null && group.age <= row.ageMax));

// The row for this member: one for their sex before an "any" one.
export function rowFor(rows, group) {
  const matching = (rows || []).filter((r) => fits(r, group));
  return matching.find((r) => r.sex !== "any") || matching[0] || null;
}

export const meets = (better, value, mark) => (better === "lower" ? value <= mark : value >= mark);

// One event's result: { value, standard, met, points } (standard / points null when not set).
export function scoreEvent(assessment, event, value, group) {
  const has = value != null && Number.isFinite(Number(value));
  if (assessment.scoring === "points") {
    const table = rowFor(event.pointsTables, group);
    if (!table) return { value: has ? value : null, standard: null, met: null, points: null, table: null };
    const earned = has ? table.rows.filter((r) => meets(event.better, value, r.value)).map((r) => r.points) : [];
    const points = earned.length ? Math.max(...earned) : has ? 0 : null;
    const floor = event.minPoints;
    return { value: has ? value : null, standard: null, table, points, met: points == null ? null : floor == null ? points > 0 : points >= floor };
  }
  const row = rowFor(event.standards, group);
  if (!row) return { value: has ? value : null, standard: null, met: null, points: null };
  return { value: has ? value : null, standard: row.value, met: has ? meets(event.better, value, row.value) : null, points: null };
}

// One attempt: { events: [...per event], ready (every event has a standard), passed, total }.
export function scoreAttempt(assessment, results, group) {
  const events = assessment.events.map((e) => ({ event: e, ...scoreEvent(assessment, e, results?.[e.key], group) }));
  const ready = events.length > 0 && events.every((e) => (assessment.scoring === "points" ? e.table : e.standard != null));
  const total = assessment.scoring === "points" ? events.reduce((t, e) => t + (e.points || 0), 0) : null;
  const allMet = events.every((e) => e.met === true);
  const passed = ready && allMet && (assessment.scoring !== "points" || assessment.passPoints == null || total >= assessment.passPoints);
  return { events, ready, passed, total };
}

// An agency is met when each of its assessments with events has a passing attempt.
export function agencyMet(agency, attempts, group) {
  const tests = agency.assessments.filter((a) => a.events.length > 0);
  if (!tests.length) return false;
  return tests.every((a) => attempts.some((t) => t.agency === agency.key && t.assessment === a.key && scoreAttempt(a, t.results, group).passed));
}

// The member's best per exercise from their practice attempts (and `challengeBests`, from the
// Fitness Challenges): { exercise: value }.
export function exerciseBests(attempts, cfg = config, challengeBests = {}) {
  const out = { ...challengeBests };
  for (const t of attempts) {
    const a = getAgency(t.agency, cfg)?.assessments.find((x) => x.key === t.assessment);
    if (!a) continue;
    for (const e of a.events) {
      const v = t.results?.[e.key];
      if (e.exercise === "custom" || v == null) continue;
      const ex = exerciseFor(e.exercise);
      if (out[e.exercise] == null || meets(ex.better, v, out[e.exercise])) out[e.exercise] = v;
    }
  }
  return out;
}

// Which readiness badges the member has earned now (keys).
export function earnedBadges({ attempts, following, group, challengeBests = {} }, cfg = config) {
  const bests = exerciseBests(attempts, cfg, challengeBests);
  const met = visibleAgencies(cfg).filter((a) => agencyMet(a, attempts, group));
  const out = [];
  for (const b of readinessBadges(cfg.thresholds)) {
    if (b.key === "first-assessment" ? attempts.length > 0
      : b.key === "academy-ready" ? met.some((a) => following.includes(a.key))
      : b.key === "multi-agency" ? met.length >= cfg.thresholds.multiAgency
      : b.min != null ? bests[b.exercise] != null && bests[b.exercise] >= b.min
      : b.under != null ? bests[b.exercise] != null && bests[b.exercise] < b.under
      : false) out.push(b.key);
  }
  return out;
}

// A member's age this year from a birth year.
export const ageFrom = (birthYear, year) => (Number.isInteger(birthYear) && birthYear > 1900 ? year - birthYear : null);
export const SEX_LABEL = { male: "Men", female: "Women", any: "Everyone" };
export function groupLabel(row) {
  if (!row) return "";
  const ages = row.ageMin != null && row.ageMax != null ? `${row.ageMin}–${row.ageMax}` : row.ageMin != null ? `${row.ageMin}+` : row.ageMax != null ? `up to ${row.ageMax}` : "all ages";
  return `${SEX_LABEL[row.sex] || "Everyone"}, ${ages}`;
}

export const MAX_ATTEMPTS = 200;
