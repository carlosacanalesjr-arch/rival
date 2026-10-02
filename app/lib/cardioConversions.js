// Cardio Converter — pure conversion math + exercise-name matching. No Supabase/React here
// on purpose, so the three spec test cases (1 mile run / 2000m row / 50 cal Echo Bike) can be
// checked with plain function calls before any UI exists, and so CardioConversionsContext.js
// and the admin editor can both lean on the exact same math.

export const UNITS = { METERS: "meters", CALORIES: "calories", REPS: "reps" };

// "Round to clean numbers" per the spec: nearest 50m, 5 cal, or 5 reps.
export const ROUND_STEP = {
  [UNITS.METERS]: 50,
  [UNITS.CALORIES]: 5,
  [UNITS.REPS]: 5,
};

export function roundForUnit(value, unit) {
  const step = ROUND_STEP[unit] || 1;
  return Math.round(value / step) * step;
}

// Picks the sex-specific ratio amount for a cardio_conversions row (amount equal to 400m of
// running), falling back to the unisex `amount` when the row has no M/F split, or when the
// athlete's sex is unknown/unset — never guesses a sex that wasn't given.
export function ratioForSex(row, sex) {
  if (sex === "male" && row.male_amount != null) return Number(row.male_amount);
  if (sex === "female" && row.female_amount != null) return Number(row.female_amount);
  return Number(row.amount);
}

// Converts `amount` of sourceRow's exercise into the equivalent amount of targetRow's
// exercise, routed through a 400m-run-equivalent intermediate value exactly as specced:
// amount ÷ source ratio × 400, then ÷ 400 × target ratio. Rounded to a clean number for the
// target's own unit. Returns null if either row has no usable ratio (e.g. ratio of 0).
export function convertBetween({ amount, sourceRow, targetRow, sex }) {
  const sourceRatio = ratioForSex(sourceRow, sex);
  const targetRatio = ratioForSex(targetRow, sex);
  if (!sourceRatio || !targetRatio || amount == null || Number.isNaN(amount)) return null;
  const runMetersEquivalent = (amount / sourceRatio) * 400;
  const rawTarget = (runMetersEquivalent / 400) * targetRatio;
  return roundForUnit(rawTarget, targetRow.unit);
}

// Converts every other active exercise's equivalent for a given source exercise + amount.
// `exercises` is the full active cardio_conversions list; `sourceRow` must be a member of it.
export function convertToAll({ exercises, sourceRow, amount, sex }) {
  return exercises
    .filter((row) => row.id !== sourceRow.id)
    .map((row) => ({ row, value: convertBetween({ amount, sourceRow, targetRow: row, sex }) }))
    .filter((entry) => entry.value != null);
}

// ---------------------------------------------------------------------------
// Matching a TrainingFlow program exercise's display name (e.g. "Rowing Technique", "Burpee
// Broad Jump") to a seeded cardio_conversions exercise, so the Swap button only shows on rows
// that clearly map to something convertible. Deliberately a short, curated alias list rather
// than loose fuzzy matching — a wrong guess would pre-fill the wrong exercise. "Burpees"
// intentionally also catches burpee variants (e.g. broad jump) since this tool is already an
// approximate-equivalence converter, not an exact one.
// ---------------------------------------------------------------------------

export const EXERCISE_ALIASES = {
  Run: ["run", "running"],
  Treadmill: ["treadmill"],
  Row: ["row", "rowing"],
  SkiErg: ["skierg", "ski erg"],
  BikeErg: ["bikeerg", "bike erg"],
  "Echo Bike": ["echo bike", "assault bike", "air bike"],
  Swim: ["swim", "swimming"],
  "Jump Rope Singles": ["jump rope", "single under"],
  "Double Unders": ["double under"],
  Burpees: ["burpee"],
};

export function matchCardioExerciseName(displayName) {
  if (!displayName) return null;
  const lower = displayName.toLowerCase();
  for (const [canonicalName, aliases] of Object.entries(EXERCISE_ALIASES)) {
    if (aliases.some((alias) => lower.includes(alias))) return canonicalName;
  }
  return null;
}

// Parses a TrainingFlow exercise's `reps` prescription string (the only field program
// exercises store a quantity in — see programsData.js) into { amount, unit }. Today's program
// data only ever writes meters ("250m") or a bare rep count ("30") into `reps`, so anything
// else (time-based, weight-based prescriptions) returns null and the Swap button simply
// doesn't show rather than guessing a unit.
export function parseCardioAmount(reps) {
  if (!reps) return null;
  const trimmed = String(reps).trim();
  const metersMatch = /^(\d+(?:\.\d+)?)\s*m$/i.exec(trimmed);
  if (metersMatch) return { amount: parseFloat(metersMatch[1]), unit: UNITS.METERS };
  const repsMatch = /^(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (repsMatch) return { amount: parseFloat(repsMatch[1]), unit: UNITS.REPS };
  return null;
}

// Finds the cardio_conversions row matching a canonical name + unit pair (a given exercise
// name can have more than one row — e.g. Row by meters and Row by calories are separate rows).
export function findRow(exercises, name, unit) {
  return exercises.find((row) => row.name === name && row.unit === unit) || null;
}
