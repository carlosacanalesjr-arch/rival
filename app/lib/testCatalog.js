// The built-in test catalog: every DEKA, HYROX, General (Strength / Running) and Olympic
// Weightlifting test added with the format picker. No "use client": the server and the app share it.
// (The older families keep their own files and ids: dekaTests.js, hyroxTests.js, hyroxWallBalls.js
// and the max-rep tests in strengthChallenges.js.)
//
// One MOVEMENT is one challenge for members, with a FORMAT per way of doing it ("Air Bike" →
// 25 cal for time | max cal in 60 s). Each format is its own monthly challenge underneath, with its
// own leaderboard, points and attempts (app/lib/challengeFormats.js). Ids:
//   t-<movement>-<format>-YYYY-MM          e.g. t-deka-airbike-25cal-2027-01
// Olympic Weightlifting is personal PR tracking with no month (app/lib/liftLog.js):
//   t-owl-<lift>-<n>rm                     e.g. t-owl-snatch-1rm
//   t-owl-cx-<complex key>-<n>rm           complexes the admin defines
//
// Competitive or Personal is never set by hand: it comes from the proof and the effort's length,
// by the one rule in app/lib/challengeRules.js.
//   proof: "video"    max reps in a fixed time, filmed (competitive when the time is ≤ 60 s)
//          "monitor"  a machine with a monitor: a photo of the final screen + a 15–30 s finish clip
//          "app"      a GPS app screenshot or a treadmill photo (the running time trials)
//          "liftlog"  Olympic Weightlifting: a personal lift log with PRs (liftLog.js)
//          "none"     personal: a typed result, a photo optional
//
// Format kinds:
//   reps      { seconds, maxReps }            most reps in `seconds`
//   cal       { seconds, max }                most calories in `seconds` (monitor)
//   meters    { seconds, max }                most meters in `seconds` (monitor)
//   for-cal   { cal }                         `cal` calories for time (monitor)
//   for-m     { meters }                      `meters` for time (monitor, app run, or a personal carry/sled)
//   hold      {}                              longest hold (personal), badges at `milestones`
//   unbroken  { maxReps }                     most reps unbroken (personal)
//   rm        { reps }                        heaviest `reps`-rep max (lift log)
//   level     {}                              highest beep-test level + shuttle (personal)
//   paced     { seconds }                     keep a cadence up to `seconds` (personal: step test, stair climb)
//   for-time  {}                              for time over the admin's distance (personal: drag, carry)
// A video "unbroken" set with `capSeconds` (≤ 60) is competitive (strict pull-ups).
//
// Movement standards and equipment (weights / heights) are written by the admin in Admin >
// Challenges > Templates or right on the challenge page, saved in challenge_templates
// "challenge_tests" (migration 20270109000000_challenge_tests.sql). So are the admin's formats
// switched off, and the Olympic Weightlifting complexes.
import { COMPETITIVE_KIND, TRAINING_KIND } from "@/app/lib/strengthChallenges";
import { zonedDate } from "@/app/lib/challengeTimeZone";
import { competitionMode, MONITOR_CLIP, PERSONAL_RULES, videoLimitFor } from "@/app/lib/challengeRules";
import { COMPLEX_RMS, LIFT_CATEGORY, LIFTS, MIN_PR_KG, PR_POINTS, SAFETY_NOTE, VIDEO_MAX_SECONDS } from "@/app/lib/liftLog";
import { LOADED_SAFETY_NOTE, SAFETY_CATEGORY } from "@/app/lib/safetyPrep";
import { applyFormatsOff, formatGroupFor, metersLabel, monthName, secondsLabel, secondsShort } from "@/app/lib/challengeFormats";

// The first month the catalog's tests run (YYYY-MM).
export const CATALOG_FIRST_MONTH = "2027-01";
export const CATALOG_SETTINGS_KEY = "challenge_tests";
export const STANDARD_MAX = 2000;
const EQUIPMENT_MAX = 40;

// Personal hold badges (seconds): 1, 2, 3 and 5 minutes.
export const HOLD_MILESTONES = [60, 120, 180, 300];

// Equipment the admin fills in (men / women), shown on the test and in the submit form.
const EQ = {
  ball: { label: "Ball weight", item: "ball", measure: "weight", inVideo: "the ball's weight label" },
  kettlebell: { label: "Kettlebell weight", item: "kettlebell", measure: "weight", inVideo: "the kettlebell's weight" },
  sandbag: { label: "Sandbag weight", item: "sandbag", measure: "weight", inVideo: "the sandbag's weight label" },
  farmers: { label: "Farmer's weight (each hand)", item: "handles", measure: "weight", inVideo: null },
  sled: { label: "Sled load", item: "sled", measure: "weight", inVideo: null },
  wallBall: { label: "Wall ball / target", item: "ball", measure: "weight", inVideo: null },
  // Safety Prep (the admin sets the weights and distances).
  vest: { label: "Vest weight", item: "vest", measure: "weight", inVideo: null },
  dummy: { label: "Dummy weight and drag distance", item: "dummy", measure: "weight and distance", inVideo: null },
  carry: { label: "Equipment weight and carry distance", item: "equipment", measure: "weight and distance", inVideo: null },
};

// ---------------------------------------------------------------------------------------------
// THE CATALOG. Formats are listed easiest / shortest first: that's the order of the picker.
// ---------------------------------------------------------------------------------------------
// Safety Prep pull-ups: the monthly volume tiers (one format each, personal).
export const PULLUP_VOLUME_TIERS = [200, 300, 500];

const reps = (seconds, maxReps) => ({ key: seconds === 60 ? "1min" : `${seconds}s`, kind: "reps", seconds, maxReps });

export const CATALOG = [
  // DEKA: machines (competitive, monitor).
  {
    key: "deka-airbike",
    category: "DEKA",
    name: "DEKA Air Bike",
    machine: "air bike",
    proof: "monitor",
    formats: [
      { key: "60s", kind: "cal", seconds: 60, max: 80 },
      { key: "25cal", kind: "for-cal", cal: 25 },
    ],
  },
  {
    key: "deka-row",
    category: "DEKA",
    name: "DEKA RowErg",
    machine: "RowErg",
    proof: "monitor",
    formats: [
      { key: "30s", kind: "meters", seconds: 30, max: 300 },
      { key: "1min", kind: "meters", seconds: 60, max: 600 },
      { key: "500m", kind: "for-m", meters: 500 },
    ],
  },
  {
    key: "deka-ski",
    category: "DEKA",
    name: "DEKA SkiErg",
    machine: "SkiErg",
    proof: "monitor",
    formats: [
      { key: "30s", kind: "meters", seconds: 30, max: 300 },
      { key: "1min", kind: "meters", seconds: 60, max: 600 },
      { key: "500m", kind: "for-m", meters: 500 },
    ],
  },
  // DEKA: personal.
  {
    key: "deka-farmers",
    category: "DEKA",
    name: "DEKA Farmer's Carry",
    noun: "farmer's carry",
    proof: "none",
    equipment: EQ.farmers,
    formats: [{ key: "100m", kind: "for-m", meters: 100 }],
  },
  {
    key: "deka-sled",
    category: "DEKA",
    name: "DEKA Sled Push/Pull",
    noun: "sled",
    proof: "none",
    equipment: EQ.sled,
    formats: [
      { key: "push-100m", kind: "for-m", meters: 100, label: "Push 100m", short: "Push" },
      { key: "pull-100m", kind: "for-m", meters: 100, label: "Pull 100m", short: "Pull" },
    ],
  },

  // HYROX: video (competitive).
  { key: "hyrox-bbj", category: "HYROX", name: "Burpee Broad Jumps", noun: "burpee broad jumps", proof: "video", formats: [reps(60, 40)] },
  {
    key: "hyrox-sandbag-lunges",
    category: "HYROX",
    name: "Sandbag Lunges",
    noun: "sandbag lunges",
    proof: "video",
    equipment: EQ.sandbag,
    formats: [reps(60, 70)],
  },
  // HYROX: personal.
  {
    key: "hyrox-wb-unbroken",
    category: "HYROX",
    name: "Max Wall Balls Unbroken",
    noun: "wall balls",
    proof: "none",
    equipment: EQ.wallBall,
    formats: [{ key: "max", kind: "unbroken", maxReps: 1000, label: "Unbroken set", short: "Max" }],
  },
  {
    key: "hyrox-sled",
    category: "HYROX",
    name: "HYROX Sled Push/Pull",
    noun: "sled",
    proof: "none",
    equipment: EQ.sled,
    formats: [
      { key: "push-50m", kind: "for-m", meters: 50, label: "Push 50m", short: "Push" },
      { key: "pull-50m", kind: "for-m", meters: 50, label: "Pull 50m", short: "Pull" },
    ],
  },
  { key: "hyrox-farmers", category: "HYROX", name: "HYROX Farmer's Carry", noun: "farmer's carry", proof: "none", equipment: EQ.farmers, formats: [{ key: "200m", kind: "for-m", meters: 200 }] },
  { key: "hyrox-bbj-80m", category: "HYROX", name: "Burpee Broad Jumps 80m", noun: "burpee broad jumps", proof: "none", formats: [{ key: "80m", kind: "for-m", meters: 80 }] },

  // General: Strength.
  { key: "kb-swings", category: "Strength", name: "Kettlebell Swings", noun: "kettlebell swings", proof: "video", equipment: EQ.kettlebell, formats: [reps(60, 120)] },
  { key: "farmers-hold", category: "Strength", name: "Farmer's Hold", noun: "farmer's hold", proof: "none", equipment: EQ.farmers, formats: [{ key: "hold", kind: "hold" }] },
  { key: "dead-hang", category: "Strength", name: "Dead Hang", noun: "dead hang", proof: "none", formats: [{ key: "hold", kind: "hold" }] },
  { key: "plank", category: "Strength", name: "Plank Hold", noun: "plank", proof: "none", formats: [{ key: "hold", kind: "hold" }] },
  { key: "wall-sit", category: "Strength", name: "Wall Sit", noun: "wall sit", proof: "none", formats: [{ key: "hold", kind: "hold" }] },
  { key: "sandbag-carry", category: "Strength", name: "Sandbag Carry", noun: "sandbag carry", proof: "none", equipment: EQ.sandbag, formats: [{ key: "100m", kind: "for-m", meters: 100 }] },

  // General: Running (competitive: a GPS app screenshot or a treadmill photo).
  {
    key: "run-tt",
    category: "Running",
    name: "Fastest Run",
    proof: "app",
    formats: [
      { key: "400m", kind: "for-m", meters: 400, label: "Fastest 400m", short: "400m" },
      { key: "mile", kind: "for-m", meters: 1609, label: "Fastest mile", short: "Mile", distanceName: "1 mile" },
      { key: "5k", kind: "for-m", meters: 5000, label: "Fastest 5K", short: "5K", distanceName: "5K" },
    ],
  },

  // Safety Prep (app/lib/safetyPrep.js): Fitness Challenges. Behind its launch switch.
  {
    key: "sp-run",
    category: SAFETY_CATEGORY,
    name: "Run",
    proof: "app",
    formats: [
      { key: "300m", kind: "for-m", meters: 300, label: "300m sprint", short: "300m", distanceName: "300m" },
      { key: "1-5mi", kind: "for-m", meters: 2414, label: "1.5 miles", short: "1.5 mi", distanceName: "1.5 miles" },
      { key: "2mi", kind: "for-m", meters: 3219, label: "2 miles", short: "2 mi", distanceName: "2 miles" },
    ],
  },
  {
    key: "sp-row",
    category: SAFETY_CATEGORY,
    name: "Row",
    machine: "rower",
    proof: "monitor",
    formats: [
      { key: "500m", kind: "for-m", meters: 500 },
      { key: "2000m", kind: "for-m", meters: 2000, label: "2,000m for time", short: "2,000m" },
      { key: "4min", kind: "meters", seconds: 240, max: 1600, label: "Max meters in 4 minutes", short: "4 min" },
    ],
  },
  {
    key: "sp-pushups",
    category: SAFETY_CATEGORY,
    name: "Push-Ups",
    noun: "push-ups",
    proof: "video",
    formats: [reps(60, 100), { key: "2min", kind: "reps", seconds: 120, maxReps: 200 }, { key: "unbroken", kind: "unbroken", maxReps: 300, label: "Max unbroken", short: "Unbroken" }],
  },
  { key: "sp-situps", category: SAFETY_CATEGORY, name: "Sit-Ups", noun: "sit-ups", proof: "video", formats: [reps(60, 100), { key: "2min", kind: "reps", seconds: 120, maxReps: 200 }] },
  {
    key: "sp-pullups",
    category: SAFETY_CATEGORY,
    name: "Strict Pull-Ups",
    noun: "strict pull-ups",
    proof: "video",
    formats: [
      // Competitive: on video with the one-time code.
      { key: "1min", kind: "reps", seconds: 60, maxReps: 80, label: "Max in 1 minute", short: "1 min" },
      { key: "unbroken", kind: "unbroken", maxReps: 60, capSeconds: 60, label: "Max unbroken", short: "Unbroken" },
      // Personal: the fastest set of a rep count, and the month's volume (logged like miles).
      { key: "fastest-20", kind: "for-reps", reps: 20, label: "Fastest 20", short: "Fastest 20" },
      { key: "fastest-30", kind: "for-reps", reps: 30, label: "Fastest 30", short: "Fastest 30" },
      ...PULLUP_VOLUME_TIERS.map((total) => ({ key: `${total}-month`, kind: "volume", total, maxLog: 200, label: `${total} this month`, short: String(total) })),
    ],
  },
  { key: "sp-plank", category: SAFETY_CATEGORY, name: "Plank Hold", noun: "plank", proof: "none", formats: [{ key: "hold", kind: "hold" }] },
  { key: "sp-beep", category: SAFETY_CATEGORY, name: "20m Beep Test", noun: "beep test", proof: "none", formats: [{ key: "level", kind: "level", label: "Highest level", short: "Level" }] },
  {
    key: "sp-step",
    category: SAFETY_CATEGORY,
    name: "Step Test",
    noun: "step test",
    proof: "none",
    stepTimer: true,
    formats: [{ key: "5min", kind: "paced", seconds: 300, label: "5 minutes", short: "5 min" }],
  },
  {
    key: "sp-stair",
    category: SAFETY_CATEGORY,
    name: "Weighted Stair Climb",
    noun: "weighted stair climb",
    proof: "none",
    equipment: EQ.vest,
    safetyNote: LOADED_SAFETY_NOTE,
    formats: [{ key: "3min", kind: "paced", seconds: 180, label: "3 minutes", short: "3 min" }],
  },
  { key: "sp-drag", category: SAFETY_CATEGORY, name: "Dummy Drag", noun: "dummy drag", proof: "none", equipment: EQ.dummy, safetyNote: LOADED_SAFETY_NOTE, formats: [{ key: "time", kind: "for-time", label: "For time", short: "Time" }] },
  {
    key: "sp-carry",
    category: SAFETY_CATEGORY,
    name: "Equipment Carry",
    noun: "equipment carry",
    proof: "none",
    equipment: EQ.carry,
    safetyNote: LOADED_SAFETY_NOTE,
    formats: [{ key: "time", kind: "for-time", label: "For time", short: "Time" }],
  },

  // Olympic Weightlifting: personal PR tracking (app/lib/liftLog.js), no month. Behind its launch
  // switch (challengeCategories.js). Complexes are added by the admin (complexMovement below).
  ...LIFTS.map((l, i) => ({
    key: `owl-${l.key}`,
    order: i,
    category: LIFT_CATEGORY,
    name: l.name,
    proof: "liftlog",
    lift: l.key,
    formats: l.rms.map((r) => ({ key: `${r}rm`, kind: "rm", reps: r })),
  })),
];

// ---------------------------------------------------------------------------------------------
// Admin settings (challenge_templates "challenge_tests").
// ---------------------------------------------------------------------------------------------
const cleanText = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

export const MAX_COMPLEXES = 20;

// A complex: { key, name, movements: ["Clean", "Front Squat", "Jerk"], rms: [1] }.
function cleanComplex(raw) {
  const name = cleanText(raw?.name, 60);
  const movements = (Array.isArray(raw?.movements) ? raw.movements : String(raw?.movements || "").split(/\s*\+\s*|\n/))
    .map((m) => cleanText(m, 40))
    .filter(Boolean)
    .slice(0, 6);
  const key = slug(raw?.key || name);
  if (!name || !key || movements.length < 2) return null;
  const rms = [...new Set((Array.isArray(raw?.rms) ? raw.rms : [1]).map(Number).filter((r) => COMPLEX_RMS.includes(r)))].sort((a, b) => a - b);
  return { key, name, movements, rms: rms.length ? rms : [1] };
}

export function cleanCatalogSettings(raw) {
  const movements = {};
  for (const m of CATALOG) {
    const r = raw?.movements?.[m.key] || {};
    const entry = { movementStandard: cleanText(r.movementStandard, STANDARD_MAX) };
    if (m.equipment) {
      entry.equipmentMen = cleanText(r.equipmentMen, EQUIPMENT_MAX);
      entry.equipmentWomen = cleanText(r.equipmentWomen, EQUIPMENT_MAX);
    }
    movements[m.key] = entry;
  }
  const complexes = [];
  for (const c of Array.isArray(raw?.complexes) ? raw.complexes : []) {
    const clean = cleanComplex(c);
    if (clean && !complexes.some((x) => x.key === clean.key)) complexes.push(clean);
    if (complexes.length >= MAX_COMPLEXES) break;
  }
  // Complexes' movement standards (by the complex's movement key).
  for (const c of complexes) {
    const k = complexMovementKey(c.key);
    movements[k] = { movementStandard: cleanText(raw?.movements?.[k]?.movementStandard, STANDARD_MAX) };
  }
  const formatsOff = {};
  for (const [base, keys] of Object.entries(raw?.formatsOff && typeof raw.formatsOff === "object" ? raw.formatsOff : {})) {
    if (!/^[a-z0-9-]{1,80}$/.test(base) || !Array.isArray(keys)) continue;
    const clean = [...new Set(keys.filter((k) => typeof k === "string" && /^[a-z0-9-]{1,40}$/.test(k)))].slice(0, 20);
    if (clean.length) formatsOff[base] = clean;
  }
  return { movements, complexes, formatsOff };
}

// `current` changed by one admin edit:
//   group = a movement key  patch { movementStandard?, equipmentMen?, equipmentWomen? }
//   group = "formats"       patch { base, format, on }   switch one format on or off
//   group = "complexes"     patch { complexes: [...] }   the whole list
export function mergeCatalogSettings(current, group, patch) {
  const base = cleanCatalogSettings(current);
  if (group === "formats") {
    if (typeof patch?.base !== "string" || typeof patch?.format !== "string") return base;
    const off = new Set(base.formatsOff[patch.base] || []);
    if (patch.on) off.delete(patch.format);
    else off.add(patch.format);
    return cleanCatalogSettings({ ...base, formatsOff: { ...base.formatsOff, [patch.base]: [...off] } });
  }
  if (group === "complexes") {
    return cleanCatalogSettings({ ...base, complexes: Array.isArray(patch?.complexes) ? patch.complexes : base.complexes });
  }
  if (!base.movements[group]) return base;
  const fields = Object.fromEntries(
    ["movementStandard", "equipmentMen", "equipmentWomen"].filter((k) => typeof patch?.[k] === "string").map((k) => [k, patch[k]])
  );
  return cleanCatalogSettings({ ...base, movements: { ...base.movements, [group]: { ...base.movements[group], ...fields } } });
}

const settings = cleanCatalogSettings({});

// Applied wherever definitions load (ChallengesContext.js, server customChallengeStore.js).
export function applyCatalogOverrides(raw) {
  Object.assign(settings, cleanCatalogSettings(raw));
  applyFormatsOff(settings.formatsOff);
}

export const catalogSettings = () => settings;

// ---------------------------------------------------------------------------------------------
// Olympic Weightlifting complexes (the admin's).
// ---------------------------------------------------------------------------------------------
const complexMovementKey = (key) => `owl-cx-${key}`;

function complexMovement(c) {
  return {
    key: complexMovementKey(c.key),
    category: LIFT_CATEGORY,
    name: c.name,
    complex: c.movements,
    proof: "liftlog",
    lift: `cx-${c.key}`,
    formats: c.rms.map((r) => ({ key: `${r}rm`, kind: "rm", reps: r })),
  };
}

export const allMovements = () => [...CATALOG, ...settings.complexes.map(complexMovement)];

// ---------------------------------------------------------------------------------------------
// Challenges.
// ---------------------------------------------------------------------------------------------
const pad2 = (n) => String(n).padStart(2, "0");
function displayDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// The effort's length in seconds, when it has a fixed one (for the rule).
const effortSeconds = (f) => (f.kind === "reps" || f.kind === "cal" || f.kind === "meters" ? f.seconds : f.kind === "unbroken" && f.capSeconds ? f.capSeconds : null);

export const modeOf = (movement, format) => competitionMode({ proof: movement.proof, effortSeconds: effortSeconds(format) });

function formatLabel(movement, f) {
  if (f.label) return f.label;
  switch (f.kind) {
    case "reps":
      return secondsLabel(f.seconds);
    case "cal":
      return `Max cal in ${f.seconds === 60 ? "60 seconds" : secondsLabel(f.seconds)}`;
    case "meters":
      return `Max meters in ${secondsLabel(f.seconds)}`;
    case "for-cal":
      return `${f.cal} cal for time`;
    case "for-m":
      return movement.proof === "none" ? metersLabel(f.meters) : `${metersLabel(f.meters)} for time`;
    case "rm":
      return `${f.reps}RM`;
    case "hold":
      return "Longest hold";
    case "unbroken":
      return "Max unbroken";
    default:
      return f.key;
  }
}

function formatShort(f) {
  if (f.short) return f.short;
  if (f.kind === "reps" || f.kind === "cal" || f.kind === "meters") return secondsShort(f.seconds);
  if (f.kind === "for-cal") return `${f.cal} cal`;
  if (f.kind === "for-m") return metersLabel(f.meters);
  if (f.kind === "rm") return `${f.reps}RM`;
  return formatLabel({}, f);
}

// Easiest / shortest first: timed maxes by time, then distances and calories, then rep maxes.
function formatOrder(f, i) {
  if (f.kind === "reps" || f.kind === "cal" || f.kind === "meters") return f.seconds;
  if (f.kind === "for-cal") return 1000 + f.cal * 10;
  if (f.kind === "for-m") return 1000 + f.meters + i;
  if (f.kind === "rm") return f.reps;
  if (f.kind === "paced") return f.seconds;
  if (f.kind === "unbroken") return 5000 + i;
  if (f.kind === "for-reps") return 6000 + f.reps;
  if (f.kind === "volume") return 7000 + f.total;
  return i;
}

function equipmentFor(movement) {
  if (!movement.equipment) return null;
  const s = settings.movements[movement.key] || {};
  return { ...movement.equipment, men: s.equipmentMen || "", women: s.equipmentWomen || "" };
}

function base(movement, f, i, month) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const startDay = `${month}-01`;
  const endDay = `${month}-${pad2(last)}`;
  const label = formatLabel(movement, f);
  return {
    id: `t-${movement.key}-${f.key}-${month}`,
    title: `${movement.name} – ${label} · ${monthName(month)}`,
    category: movement.category,
    catalogTest: { movement: movement.key, format: f.key, kind: f.kind, proof: movement.proof },
    formatGroup: formatGroupFor({ base: `t-${movement.key}`, name: movement.name, month, formatKey: f.key, label, short: formatShort(f), order: formatOrder(f, i) }),
    period: "monthly",
    startDay,
    endDay,
    startDate: displayDay(startDay),
    endDate: displayDay(endDay),
    startLabel: displayDay(startDay).replace(/, \d{4}$/, ""),
    duration: "1 Month",
    participants: 0,
    progress: 0,
    leaderboard: [],
    settingsKey: CATALOG_SETTINGS_KEY,
    settingsGroup: movement.key,
    movementStandard: settings.movements[movement.key]?.movementStandard || "",
    equipment: equipmentFor(movement),
    ...(movement.safetyNote ? { safetyNote: movement.safetyNote } : {}),
    ...(movement.stepTimer ? { stepTimer: { seconds: f.seconds } } : {}),
    // Sorting (challengeLayout.js difficultyOf): seconds for timed maxes, meters for distances.
    seconds: f.seconds ?? null,
    distanceMeters: f.meters ?? null,
  };
}

function competitive(movement, f, i, month) {
  const b = base(movement, f, i, month);
  const label = b.formatGroup.label;
  const common = {
    ...b,
    kind: COMPETITIVE_KIND,
    type: "competitive",
    prize: "Leaderboard feature",
    accent: "from-rival-red to-rival-red-dim",
    badgeTitle: `${movement.name} ${label} — Completed`,
  };
  const span = f.seconds ? secondsLabel(f.seconds) : null;

  if (movement.proof === "monitor") {
    const forTime = f.kind === "for-cal" || f.kind === "for-m";
    const unitWord = f.kind === "cal" || f.kind === "for-cal" ? "calories" : "meters";
    const target = f.kind === "for-cal" ? `${f.cal} cal` : f.kind === "for-m" ? metersLabel(f.meters) : null;
    const goal = forTime ? `Fastest ${target} on the ${movement.machine}` : `Most ${unitWord} in ${span} on the ${movement.machine}`;
    return {
      ...common,
      summary: forTime ? `${target} on the ${movement.machine} for time. Fastest time wins.` : `As many ${unitWord} as you can in ${span} on the ${movement.machine}.`,
      description: `${forTime ? `Set the ${movement.machine} monitor to ${target}` : `Set the ${movement.machine} monitor to ${span}`}, go all out, and submit your ${forTime ? "time (m:ss.t)" : unitWord} with a photo of the final screen and a ${MONITOR_CLIP.min}–${MONITOR_CLIP.max} second finish clip.`,
      goal,
      monitorTest: true,
      monitorUnit: forTime ? "time" : unitWord,
      machineName: movement.machine,
      unit: forTime ? "time" : unitWord,
      scoreFormat: forTime ? "time-tenths" : unitWord === "meters" ? "meters" : null,
      lowerIsBetter: forTime,
      minScore: forTime ? (f.cal ? f.cal * 1.5 : Math.round(f.meters / 10)) : 1,
      maxScore: forTime ? (f.cal ? f.cal * 30 : Math.round((f.meters / 500) * 600)) : f.max,
      videoMinSeconds: MONITOR_CLIP.min,
      videoMaxSeconds: MONITOR_CLIP.max,
      photoRequired: true,
      standard: [
        forTime
          ? `The monitor is set to ${target} before you start; your time is the one it shows at the finish.`
          : `The monitor is set to ${span} before you start; your result is the ${unitWord} it shows when time runs out.`,
        "The photo shows the final monitor screen, readable.",
        `The video is ${MONITOR_CLIP.min}–${MONITOR_CLIP.max} seconds, one take, showing the end of the effort with you and the monitor both in view.`,
        "Your one-time code is visible in the photo and visible or said out loud in the video.",
      ],
      badgeDetail: `${movement.category} · ${goal} · ${b.startDate} – ${b.endDate}`,
    };
  }

  if (movement.proof === "app") {
    const dist = f.distanceName || metersLabel(f.meters);
    const goal = `Fastest ${dist}`;
    return {
      ...common,
      // A photo result (no video): a GPS app screenshot or a treadmill photo.
      kind: undefined,
      photoTimeTrial: true,
      summary: `Run your fastest ${dist} this month. Fastest time wins.`,
      description: `Run ${dist} as fast as you can, outside or on a treadmill, and submit your time with a screenshot of your GPS app or a photo of the treadmill screen.`,
      goal,
      unit: "time",
      scoreFormat: "time",
      lowerIsBetter: true,
      minScore: Math.round(f.meters / 10),
      maxScore: Math.round((f.meters / 1000) * 900),
      howTo: [
        `Run ${dist}: outside with a GPS app (Strava, Garmin, Apple Fitness…) or on a treadmill.`,
        "Tap Submit Results. For a treadmill photo, get your one-time code first (valid 30 minutes) and have it in the photo with the screen.",
        "For a GPS app, screenshot the activity: the distance, time and date have to show. Its date has to be inside the challenge.",
        "Enter your time (m:ss) and attach the screenshot or photo.",
      ],
      proofRules: [
        "A GPS app screenshot shows the distance, the time and the activity's date, which is inside the challenge dates.",
        "A treadmill photo shows the final screen (distance and time) and your one-time code in the same photo.",
        "The distance has to be at least the challenge distance. Your time is for that distance (use the split, or the time at the finish).",
        "Screenshots and photos used before (by anyone, in any challenge) are flagged for review.",
      ],
      badgeDetail: `Running · ${goal} · ${b.startDate} – ${b.endDate}`,
    };
  }

  // Max unbroken, on video (one set that fits the video: strict pull-ups).
  if (f.kind === "unbroken") {
    const goal = `Most ${movement.noun} unbroken`;
    return {
      ...common,
      summary: `As many ${movement.noun} as you can in one unbroken set, on video.`,
      description: `Do one unbroken set of ${movement.noun}: no rest at the bottom, no dropping off. Film the full set and your one-time code, and submit your rep count.`,
      goal,
      unit: "reps",
      lowerIsBetter: false,
      minScore: 1,
      maxScore: f.maxReps,
      videoMaxSeconds: f.capSeconds,
      catalogMaxReps: true,
      badgeDetail: `${movement.category} · ${goal} · ${b.startDate} – ${b.endDate}`,
    };
  }

  // Max reps in a fixed time, on video.
  const goal = `Most ${movement.noun} in ${span}`;
  return {
    ...common,
    summary: `As many ${movement.noun} as you can in ${span}, on video.`,
    description: `Set a ${span} timer and do as many ${movement.noun} as you can. Film ${movement.equipment?.inVideo ? `${movement.equipment.inVideo} first, then ` : ""}the full set and your one-time code, and submit your rep count.`,
    goal,
    unit: "reps",
    lowerIsBetter: false,
    minScore: 1,
    maxScore: f.maxReps,
    videoMaxSeconds: videoLimitFor(f.seconds),
    ...(movement.equipment?.inVideo ? { weightLabelInVideo: true } : {}),
    catalogMaxReps: true,
    badgeDetail: `${movement.category} · ${goal} · ${b.startDate} – ${b.endDate}`,
  };
}

function personal(movement, f, i, month) {
  if (["reps", "level", "paced", "for-time", "for-reps", "volume"].includes(f.kind)) return personalExtra(movement, f, i, month);
  const b = base(movement, f, i, month);
  const label = b.formatGroup.label;
  const hold = f.kind === "hold";
  const timed = hold || f.kind === "for-m";
  const goal = hold
    ? `Your longest ${movement.noun}`
    : f.kind === "unbroken"
      ? `Most ${movement.noun} unbroken`
      : `Fastest ${movement.name} ${label}`;
  return {
    ...b,
    kind: TRAINING_KIND,
    type: "training",
    personalTest: true,
    summary: hold
      ? `Hold it as long as you can. Badges at ${HOLD_MILESTONES.map((s) => `${s / 60} min`).join(", ")}.`
      : f.kind === "unbroken"
        ? `As many ${movement.noun} as you can without stopping.`
        : `Your fastest ${label} ${movement.noun}.`,
    description: hold
      ? `Time your longest ${movement.noun} and log it. Your best counts, and you earn a badge at 1, 2, 3 and 5 minutes.`
      : f.kind === "unbroken"
        ? `Do as many ${movement.noun} as you can in one unbroken set and log the count.`
        : `Time your ${label} ${movement.noun} and log it. Your best (fastest) counts.`,
    goal,
    log: timed ? "time" : "reps",
    logUnit: timed ? undefined : "reps",
    logPromptText: hold ? "Your hold time" : f.kind === "unbroken" ? "Reps in one unbroken set" : "Your time",
    timePlaceholder: hold ? "m:ss, e.g. 1:45" : "m:ss, e.g. 0:48",
    unit: timed ? "time" : "reps",
    target: { kind: "best", better: f.kind === "for-m" ? "lower" : "higher", milestones: hold ? HOLD_MILESTONES : [] },
    maxLogValue: hold ? 3600 : f.kind === "unbroken" ? f.maxReps : 1800,
    photoOptional: true,
    personalReason: "It can run longer than a 60-second video, so it's personal (the competitive rule is in Admin > Challenges).",
    prize: "Completion badge",
    accent: "from-slate-600 to-slate-800",
    badgeTitle: `${movement.name} — ${hold ? "Logged" : "Completed"}`,
    badgeDetail: `${movement.category} · ${goal} · ${b.startDate} – ${b.endDate}`,
    rules: PERSONAL_RULES,
    howTo: [
      hold ? "Warm up, then start a timer and hold as long as you can with good form." : "Warm up, then do it once, timed.",
      `Tap Log Progress and type your ${timed ? "time (m:ss)" : "count"}. A photo is optional.`,
      hold ? "Your longest hold counts. Badges at 1, 2, 3 and 5 minutes." : "Your best counts. Log again any time this month to beat it.",
    ],
  };
}

// Olympic Weightlifting: one lift + rep max, a personal PR log open from the first month on.
export const LIFT_LOG_START = `${CATALOG_FIRST_MONTH}-01`;
export const LIFT_LOG_END = "2099-12-31";

function liftLogChallenge(movement, f, i) {
  const rm = `${f.reps}RM`;
  const what = movement.complex ? `${movement.name} (${movement.complex.join(" + ")})` : movement.name;
  const base = `t-${movement.key}`;
  return {
    id: `${base}-${f.key}`,
    title: `${movement.name} – ${rm}`,
    category: movement.category,
    catalogTest: { movement: movement.key, format: f.key, kind: f.kind, proof: movement.proof },
    // No month: one format picker for good ("Snatch" → 1RM | 3RM).
    formatGroup: { key: base, base, name: movement.name, movementName: movement.name, formatKey: f.key, label: rm, short: rm, order: formatOrder(f, i) },
    kind: TRAINING_KIND,
    type: "training",
    personalTest: true,
    // `order`: easiest lift first, then the rep max (challengeLayout.js difficultyOf).
    liftLog: { lift: movement.lift, reps: f.reps, complex: movement.complex || null, order: (movement.order ?? 50) * 100 + f.reps },
    period: "ongoing",
    startDay: LIFT_LOG_START,
    endDay: LIFT_LOG_END,
    startDate: displayDay(LIFT_LOG_START),
    endDate: "No end date",
    startLabel: displayDay(LIFT_LOG_START).replace(/, \d{4}$/, ""),
    duration: "Ongoing",
    participants: 0,
    progress: 0,
    leaderboard: [],
    settingsKey: CATALOG_SETTINGS_KEY,
    settingsGroup: movement.key,
    movementStandard: settings.movements[movement.key]?.movementStandard || "",
    equipment: null,
    seconds: null,
    distanceMeters: null,
    summary: `Log your ${what} ${rm} and track your PRs. A PR on video earns ${PR_POINTS} points a month.`,
    description: `Log every ${what} ${rm} you hit: the weight, the day, and your bodyweight if you like. Your first log is your baseline; after that, anything at least ${MIN_PR_KG} kg heavier than your best is a PR. Hit a PR on video in a month and earn ${PR_POINTS} points (once a month, across all your lifts).`,
    goal: `Your heaviest ${movement.name} ${rm}`,
    log: "weight",
    logUnit: "kg",
    logPromptText: "Weight lifted",
    target: { kind: "lift" },
    videoMaxSeconds: VIDEO_MAX_SECONDS,
    safetyNote: SAFETY_NOTE,
    prize: "PR badges",
    accent: "from-slate-600 to-slate-800",
    badgeTitle: `${movement.name} ${rm} — Logged`,
    badgeDetail: `${movement.category} · ${movement.name} ${rm}`,
    rules: [
      "Personal: no leaderboard. Your PR history and chart are yours.",
      `Your first log of a lift and rep max is your baseline (no PR, no points). After that, a PR beats your best by at least ${MIN_PR_KG} kg.`,
      `${PR_POINTS} points once per calendar month (Central time) for at least one PR that month with a video. PRs without a video are saved but earn no points.`,
      `PR videos: at most ${VIDEO_MAX_SECONDS} seconds, the plates loaded at the start, the full lift${f.reps > 1 ? "s" : ""}, then your one-time code at the end.`,
      "Videos used before (by anyone) are flagged for review, and PR videos can be reviewed or disputed. A rejected video's PR stops counting.",
    ],
    standard: [
      "Start the video on the bar so every plate loaded (and the collars) can be read.",
      f.reps > 1
        ? `Film all ${f.reps} reps${movement.complex ? " of the complex" : ""}, start to finish, with your whole body and the bar in frame.`
        : `Film the full lift${movement.complex ? " (every movement of the complex)" : ""}, start to finish, with your whole body and the bar in frame.`,
      "End by showing or saying your one-time code.",
      `At most ${VIDEO_MAX_SECONDS} seconds in all.`,
    ],
    howTo: [
      "Tap Log Lift and enter the weight (kg or lb), the day, and your bodyweight (optional).",
      `Going for a PR? Get your one-time code first (valid 30 minutes), film the plates, the lift${f.reps > 1 ? "s" : ""} and the code, and attach the video.`,
      "Your history and chart show every log and PR.",
    ],
  };
}

function challengeFor(movement, f, i, month) {
  return modeOf(movement, f) === "competitive" ? competitive(movement, f, i, month) : personal(movement, f, i, month);
}

const ID = /^t-([a-z0-9-]+)-(\d{4})-(\d{2})$/;

// The catalog challenge for an id (any month), or null.
// Personal: max reps in a longer time (2 minutes), a beep-test level, a paced test (step test,
// stair climb: how long you kept the cadence) and a drag / carry for time.
function personalExtra(movement, f, i, month) {
  const b = base(movement, f, i, month);
  const span = f.seconds ? secondsLabel(f.seconds) : null;
  const k = f.kind;
  const what = {
    reps: {
      goal: `Most ${movement.noun} in ${span}`,
      summary: `As many ${movement.noun} as you can in ${span}.`,
      description: `Set a ${span} timer and do as many ${movement.noun} as you can with good form. Log your count; your best counts.`,
      log: "reps",
      prompt: `${movement.name} in ${span}`,
      target: { kind: "best", better: "higher", milestones: [] },
      max: f.maxReps,
      howTo: [`Set a ${span} timer.`, `Do as many ${movement.noun} as you can with full range of motion.`, "Tap Log Progress and type your count. Log again any time this month to beat it."],
    },
    level: {
      goal: "Your highest beep-test level",
      summary: "Run the 20m shuttle beep test and log the highest level and shuttle you reach.",
      description: "Mark out 20 meters, play a 20m beep test recording, and run until you miss the beep twice in a row. Log the level and shuttle you reached (9.4 = level 9, shuttle 4).",
      log: "level",
      prompt: "Highest level and shuttle (e.g. 9.4)",
      placeholder: "e.g. 9.4 for level 9, shuttle 4",
      target: { kind: "best", better: "higher", milestones: [] },
      max: 2116,
      howTo: ["Mark two lines 20 meters apart on a flat surface.", "Play a 20m beep test recording and reach the far line before each beep.", "Stop when you miss two beeps in a row. Log the level and shuttle you reached."],
    },
    paced: {
      goal: `Keep the pace for ${span}`,
      summary: `Keep the cadence for the full ${span}. Log how long you kept it.`,
      description: movement.stepTimer
        ? `Step up and down in time with the metronome for ${span}. Use the built-in countdown and metronome on this page. Log how long you kept the cadence (${formatDurationShort(f.seconds)} is the full test).`
        : `Climb at a steady pace for ${span}${movement.equipment ? ` wearing the weight below` : ""}. Log how long you kept going without stopping (${formatDurationShort(f.seconds)} is the full test).`,
      log: "time",
      prompt: "How long you kept the pace",
      placeholder: `m:ss, up to ${formatDurationShort(f.seconds)}`,
      target: { kind: "best", better: "higher", milestones: [f.seconds] },
      max: f.seconds,
      howTo: movement.stepTimer
        ? ["Set up your step (the height is in the instructions below).", "Start the countdown: step up, up, down, down on each beat of the metronome.", "Stop if you can't keep the beat. Log how long you kept it."]
        : ["Warm up first. Build up the weight gradually over several sessions.", `Climb at a steady pace for ${span} without stopping or holding the rails.`, "Log how long you kept going."],
    },
    // The fastest set of a rep count (Fastest 20 pull-ups).
    "for-reps": {
      goal: `Fastest ${f.reps} ${movement.noun}`,
      summary: `Your fastest time for ${f.reps} ${movement.noun}. Rest as needed; the clock keeps running.`,
      description: `Start a timer and do ${f.reps} ${movement.noun} with good form, resting whenever you need to (the clock keeps running). Log your time; your best (fastest) counts.`,
      log: "time",
      prompt: `Your time for ${f.reps}`,
      placeholder: "m:ss, e.g. 2:30",
      target: { kind: "best", better: "lower", milestones: [] },
      max: 3600,
      howTo: ["Start a timer.", `Do ${f.reps} ${movement.noun} with full range of motion, resting when you need to.`, "Stop the timer on the last rep and log your time (m:ss)."],
    },
    // The month's volume: every set adds up (logged like miles).
    volume: {
      goal: `${f.total} ${movement.noun} this month`,
      summary: `Add up ${f.total} ${movement.noun} this month, a set at a time.`,
      description: `Log every set of ${movement.noun} you do this month. They add up; reach ${f.total} before the month ends to earn the badge.`,
      log: "reps",
      prompt: `${movement.name} in this set or session`,
      target: { kind: "total", total: f.total },
      max: f.maxLog,
      howTo: ["Do your sets whenever you train.", "Tap Log Progress after a set or a session and type how many you did.", `Your logs add up. Reach ${f.total} this month for the badge.`],
    },
    "for-time": {
      goal: `Fastest ${movement.noun}`,
      summary: `Your fastest ${movement.noun} over the set distance.`,
      description: `${movement.equipment ? "Use the weight and distance below. " : ""}Time yourself from start to finish and log it. Your best (fastest) counts.`,
      log: "time",
      prompt: "Your time",
      placeholder: "m:ss, e.g. 0:48",
      target: { kind: "best", better: "lower", milestones: [] },
      max: 1800,
      howTo: ["Warm up first. Build up the weight gradually over several sessions.", "Set out the distance, start a timer and go.", "Tap Log Progress and type your time (m:ss)."],
    },
  }[k];
  return {
    ...b,
    kind: TRAINING_KIND,
    type: "training",
    personalTest: true,
    summary: what.summary,
    description: what.description,
    goal: what.goal,
    log: what.log,
    logUnit: what.log === "reps" ? (k === "volume" ? movement.noun : "reps") : undefined,
    logPromptText: what.prompt,
    timePlaceholder: what.placeholder,
    unit: what.log === "reps" ? "reps" : what.log === "level" ? "level" : "time",
    target: what.target,
    maxLogValue: what.max,
    photoOptional: true,
    personalReason:
      k === "reps"
        ? "It runs longer than a 60-second video, so it's personal (the competitive rule is in Admin > Challenges)."
        : k === "for-reps" || k === "volume"
          ? "It's a personal goal: logged by you, for a badge."
        : "There's no video or monitor proof for it, so it's personal (the competitive rule is in Admin > Challenges).",
    prize: "Completion badge",
    accent: "from-slate-600 to-slate-800",
    badgeTitle: `${movement.name} — Completed`,
    badgeDetail: `${movement.category} · ${what.goal} · ${b.startDate} – ${b.endDate}`,
    rules: PERSONAL_RULES,
    howTo: what.howTo,
  };
}

const formatDurationShort = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const LIFT_ID = /^t-(owl-[a-z0-9-]+)$/;

export function getCatalogChallenge(id) {
  const lift = typeof id === "string" && id.match(LIFT_ID);
  if (lift) {
    for (const movement of allMovements()) {
      if (movement.proof !== "liftlog") continue;
      const i = movement.formats.findIndex((f) => `${movement.key}-${f.key}` === lift[1]);
      if (i >= 0) return liftLogChallenge(movement, movement.formats[i], i);
    }
    return null;
  }
  const match = typeof id === "string" && id.match(ID);
  if (!match) return null;
  const [, rest, y, m] = match;
  const month = `${y}-${m}`;
  if (Number(m) < 1 || Number(m) > 12 || month < CATALOG_FIRST_MONTH) return null;
  for (const movement of allMovements()) {
    if (!rest.startsWith(`${movement.key}-`)) continue;
    const i = movement.formats.findIndex((f) => `${movement.key}-${f.key}` === rest);
    if (i >= 0) return challengeFor(movement, movement.formats[i], i, month);
  }
  return null;
}

export const isCatalogId = (id) => typeof id === "string" && id.startsWith("t-") && Boolean(getCatalogChallenge(id));
export const isCatalogTest = (c) => Boolean(c?.catalogTest);
export const isMonitorTest = (c) => Boolean(c?.monitorTest);

// This month's and next month's (Central), none before the first month. Formats the admin switched
// off aren't listed (ChallengesContext filters them with the rest).
export function currentCatalogChallenges(now = Date.now()) {
  const { y, m } = zonedDate(now);
  const months = [`${y}-${pad2(m)}`, m === 12 ? `${y + 1}-01` : `${y}-${pad2(m + 1)}`].filter((mo) => mo >= CATALOG_FIRST_MONTH);
  const all = allMovements();
  // Lift logs have no month: listed once.
  const lifts = all.filter((mv) => mv.proof === "liftlog").flatMap((mv) => mv.formats.map((f, i) => liftLogChallenge(mv, f, i)));
  return [...lifts, ...months.flatMap((month) => all.filter((mv) => mv.proof !== "liftlog").flatMap((mv) => mv.formats.map((f, i) => challengeFor(mv, f, i, month))))];
}

// A valid result for a catalog test: whole reps / meters / calories, tenths of a second for
// monitor times, whole seconds for run times.
export function isValidCatalogScore(challenge, score) {
  if (!Number.isFinite(score) || score < challenge.minScore || score > challenge.maxScore) return false;
  if (challenge.scoreFormat === "time-tenths") return Math.abs(score * 10 - Math.round(score * 10)) < 1e-6;
  return Number.isInteger(score);
}

// Every movement and format, for Admin > Challenges > Templates (with its mode by the rule).
export function catalogForAdmin() {
  return allMovements().map((mv) => ({
    key: mv.key,
    base: `t-${mv.key}`,
    name: mv.name,
    category: mv.category,
    proof: mv.proof,
    equipment: mv.equipment ? mv.equipment.label : null,
    complex: mv.complex || null,
    formats: mv.formats.map((f, i) => ({ key: f.key, label: formatLabel(mv, f), mode: modeOf(mv, f), order: formatOrder(f, i) })),
  }));
}
