// Event tapering settings, all in one place. No "use client": the server (AI notes) and the app
// share it. Admin > Taper can override the rules per event type without a deploy (saved in
// Supabase, supabase/migrations/20261231000000_member_events.sql); "Reset" goes back to what's
// written here.

// ---------------------------------------------------------------------------------------------
// EVENT TYPES
// ---------------------------------------------------------------------------------------------
// id is stored with each member's event: keep it once members use it.
export const TAPER_EVENT_TYPES = [
  { id: "weightlifting", label: "Weightlifting meet" },
  { id: "5k", label: "5K" },
  { id: "10k", label: "10K" },
  { id: "half_marathon", label: "Half marathon" },
  { id: "marathon", label: "Marathon" },
  { id: "hyrox", label: "HYROX" },
  { id: "deka", label: "DEKA" },
  { id: "other", label: "Other" },
];

// ---------------------------------------------------------------------------------------------
// TAPER / DELOAD RULES, per event type
// ---------------------------------------------------------------------------------------------
//   weeks         % less volume for each taper week, first week first. [20, 40, 60] is a 3-week
//                 taper: 20% less 3 weeks out, 40% less 2 weeks out, 60% less in the final week.
//                 [] means no taper.
//   volumeBasis   "sets": fewer sets (or reps, when an exercise has no sets).
//                 "mileage": shorter distances and times (or fewer intervals, when there are sets).
//   intensity     "keep": same weights and paces, just less work.
//                 "some": keep a few efforts at race intensity, the rest easy.
//                 "reduce": everything easy.
//   finalDays     the last days before the event. mode "light": workouts there are cut by
//                 lightReduction % (or the week's %, if that's more). "rest": no workouts (they move
//                 to after the event). "off": treated like the rest of the taper week.
//   recoveryDays  days after the event with no program workouts. The program then picks up where
//                 it left off: the schedule shifts, nothing is skipped.
export const DEFAULT_TAPER_RULES = {
  weightlifting: {
    weeks: [45],
    volumeBasis: "sets",
    intensity: "keep",
    finalDays: { days: 2, mode: "light", lightReduction: 60 },
    recoveryDays: 4,
  },
  "5k": {
    weeks: [30],
    volumeBasis: "mileage",
    intensity: "keep",
    finalDays: { days: 2, mode: "off", lightReduction: 60 },
    recoveryDays: 3,
  },
  "10k": {
    weeks: [30],
    volumeBasis: "mileage",
    intensity: "keep",
    finalDays: { days: 2, mode: "off", lightReduction: 60 },
    recoveryDays: 3,
  },
  half_marathon: {
    weeks: [20, 40],
    volumeBasis: "mileage",
    intensity: "keep",
    finalDays: { days: 2, mode: "off", lightReduction: 60 },
    recoveryDays: 7,
  },
  marathon: {
    weeks: [20, 40, 60],
    volumeBasis: "mileage",
    intensity: "keep",
    finalDays: { days: 2, mode: "off", lightReduction: 70 },
    recoveryDays: 10,
  },
  hyrox: {
    weeks: [35],
    volumeBasis: "sets",
    intensity: "some",
    finalDays: { days: 2, mode: "off", lightReduction: 60 },
    recoveryDays: 4,
  },
  deka: {
    weeks: [35],
    volumeBasis: "sets",
    intensity: "some",
    finalDays: { days: 2, mode: "off", lightReduction: 60 },
    recoveryDays: 4,
  },
  other: {
    weeks: [30],
    volumeBasis: "sets",
    intensity: "keep",
    finalDays: { days: 2, mode: "off", lightReduction: 60 },
    recoveryDays: 2,
  },
};

// What members read on adjusted days, by `intensity`.
export const INTENSITY_NOTES = {
  keep: "Keep the intensity: same weights and paces, less work.",
  some: "Keep one or two efforts at race intensity; take the rest easy.",
  reduce: "Keep everything easy today.",
};
export const LIGHT_DAY_NOTE = "Light day: stay loose and fresh. Stop well before you feel tired.";
export const RECOVERY_DAY_NOTE = "Recovery: rest, walk, or easy mobility. Your program picks up after this.";

// ---------------------------------------------------------------------------------------------
// MEMBERS' EVENTS
// ---------------------------------------------------------------------------------------------
// Upcoming events a member can have at a time (an event counts until its recovery days end).
export const MAX_ACTIVE_EVENTS = 2;
// Furthest ahead an event can be, and how far the calendar plans workouts.
export const MAX_DAYS_AHEAD = 400;

// ---------------------------------------------------------------------------------------------
// AI COACH NOTE (optional): a short personal note about the taper, written by Claude from only the
// event type, its date and the program (name, category, level, week). Uses ANTHROPIC_API_KEY, like
// the lift analyzer's coaching tips.
//   "off"       hidden for everyone
//   "trainer"   trainer/admin accounts only, to try it first
//   "everyone"  every signed-in member
// ---------------------------------------------------------------------------------------------
export const TAPER_AI_NOTE = "trainer";
// Notes per member per calendar month (Central time, like the Shop and the lift analyzer). A note
// that fails doesn't count. Trainer/admin accounts aren't limited.
export const TAPER_AI_NOTES_PER_MONTH = 5;
export const TAPER_AI_TRAINER_UNLIMITED = true;
export const TAPER_AI_MODEL = "claude-opus-5-5";
export const TAPER_AI_EFFORT = "low";
export const TAPER_AI_MAX_TOKENS = 3000;

// ---------------------------------------------------------------------------------------------
// Helpers shared by the app, Admin > Taper and the server
// ---------------------------------------------------------------------------------------------
export const canUseTaperNote = (user) =>
  Boolean(user) && (TAPER_AI_NOTE === "everyone" || (TAPER_AI_NOTE === "trainer" && Boolean(user.isTrainer)));

export const taperTypeLabel = (id) => TAPER_EVENT_TYPES.find((t) => t.id === id)?.label || "Event";
export const isTaperType = (id) => TAPER_EVENT_TYPES.some((t) => t.id === id);

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export const RULE_LIMITS = { maxWeeks: 6, maxReduction: 90, maxRecoveryDays: 21, maxFinalDays: 3 };

// A complete, safe rule set for one type: anything missing or out of range falls back to the
// default (or is clamped), so a bad edit can't break a member's program.
export function normalizeRules(type, raw) {
  const base = DEFAULT_TAPER_RULES[type] || DEFAULT_TAPER_RULES.other;
  const r = raw && typeof raw === "object" ? raw : {};
  const weeks = Array.isArray(r.weeks) ? r.weeks : base.weeks;
  const final = r.finalDays && typeof r.finalDays === "object" ? r.finalDays : base.finalDays;
  return {
    weeks: weeks.slice(0, RULE_LIMITS.maxWeeks).map((w) => clampInt(w, 0, RULE_LIMITS.maxReduction, 0)),
    volumeBasis: ["sets", "mileage"].includes(r.volumeBasis) ? r.volumeBasis : base.volumeBasis,
    intensity: ["keep", "some", "reduce"].includes(r.intensity) ? r.intensity : base.intensity,
    finalDays: {
      days: clampInt(final.days, 0, RULE_LIMITS.maxFinalDays, base.finalDays.days),
      mode: ["light", "rest", "off"].includes(final.mode) ? final.mode : base.finalDays.mode,
      lightReduction: clampInt(final.lightReduction, 0, RULE_LIMITS.maxReduction, base.finalDays.lightReduction),
    },
    recoveryDays: clampInt(r.recoveryDays ?? base.recoveryDays, 0, RULE_LIMITS.maxRecoveryDays, base.recoveryDays),
  };
}

// All types: the defaults above with any Admin > Taper overrides ({ type: rules }) on top.
export function mergeRules(overrides = {}) {
  return Object.fromEntries(TAPER_EVENT_TYPES.map(({ id }) => [id, normalizeRules(id, overrides[id] || DEFAULT_TAPER_RULES[id])]));
}

// One line about a rule set, e.g. "3 weeks: -20%, -40%, -60% mileage · 10 recovery days".
export function describeRules(rules) {
  const parts = [];
  if (rules.weeks.length) {
    parts.push(
      `${rules.weeks.length} week${rules.weeks.length === 1 ? "" : "s"}: ${rules.weeks.map((w) => `-${w}%`).join(", ")} ${
        rules.volumeBasis === "mileage" ? "mileage" : "volume"
      }`
    );
    if (rules.intensity === "keep") parts.push("keep intensity");
    else if (rules.intensity === "some") parts.push("keep some intensity");
    else parts.push("easy intensity");
  } else parts.push("no taper");
  if (rules.finalDays.mode !== "off" && rules.finalDays.days > 0) {
    parts.push(`last ${rules.finalDays.days} day${rules.finalDays.days === 1 ? "" : "s"} ${rules.finalDays.mode}`);
  }
  parts.push(`${rules.recoveryDays} recovery day${rules.recoveryDays === 1 ? "" : "s"}`);
  return parts.join(" · ");
}
