// Event tapering: lays a member's remaining workouts out on dates and works out which ones are
// adjusted for their events. Pure functions (no React, no storage), shared by the training screen,
// the calendar and the tests.
//
// How it works:
//   - Progress in this app is by completion (current week, days checked off), not by date. To put
//     workouts on dates, the next workout not done yet goes on today, and the rest follow at the
//     program's pace (a week's sessions spread over 7 days).
//   - Each event blocks its own day and its recovery days (and its final days, when those are
//     "rest"). A workout that would land on a blocked day moves to the next free day, and every
//     workout after it moves too: the schedule shifts, nothing is skipped.
//   - Workouts that land in an event's taper window are adjusted: less volume by that week's %, and
//     intensity per the rules. Nothing is saved: the original program never changes, and editing
//     or removing an event changes the adjustments with it.
//
// Dates are local calendar days as "YYYY-MM-DD" strings.

import { getActiveWeeks, getDaysForWeek } from "@/app/lib/programsData";
import { INTENSITY_NOTES, LIGHT_DAY_NOTE, MAX_DAYS_AHEAD, normalizeRules, taperTypeLabel } from "@/app/lib/taper/taperConfig";

// ---- Dates ------------------------------------------------------------------------------------
const DAY_MS = 86400000;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(s) {
  const m = typeof s === "string" && ISO.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const toDays = (iso) => {
  const m = ISO.exec(iso);
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS;
};
const fromDays = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromDays(toDays(iso) + n);
export const daysBetween = (fromIso, toIso) => toDays(toIso) - toDays(fromIso);

// Today on this device, as "YYYY-MM-DD".
export function localToday(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// "Sat, Mar 14" (or "Sat, Mar 14, 2028" when not this year relative to `today`).
export function formatDate(iso, { today, weekday = true } = {}) {
  if (!isIsoDate(iso)) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  const sameYear = !today || today.slice(0, 4) === iso.slice(0, 4);
  return d.toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...(weekday ? { weekday: "short" } : {}),
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

// ---- Events -----------------------------------------------------------------------------------
export const eventLabel = (event) => (event?.name?.trim() ? event.name.trim() : taperTypeLabel(event?.type));

const rulesFor = (event, allRules) => (allRules?.[event.type] ? allRules[event.type] : normalizeRules(event.type));

// The last day an event still affects (its last recovery day).
export const eventEndsOn = (event, allRules) => addDays(event.date, rulesFor(event, allRules).recoveryDays);

// Events that still matter today (not past their recovery days), soonest first.
export function activeEvents(events, today, allRules) {
  return (events || [])
    .filter((e) => isIsoDate(e.date) && eventEndsOn(e, allRules) >= today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// What one event does to one date, or null:
//   { kind: "event" | "recovery" | "rest" | "light" | "taper", reduction, week, weeks }
// week = 1 for the first taper week.
function eventEffect(event, rules, iso) {
  const before = daysBetween(iso, event.date);
  if (before === 0) return { kind: "event" };
  if (before < 0) return -before <= rules.recoveryDays ? { kind: "recovery", day: -before } : null;
  const weeks = rules.weeks.length;
  const final = rules.finalDays;
  const weekFromEnd = Math.ceil(before / 7); // 1 = the final week
  const reduction = weekFromEnd <= weeks ? rules.weeks[weeks - weekFromEnd] : 0;
  if (final.mode !== "off" && before <= final.days) {
    if (final.mode === "rest") return { kind: "rest" };
    return { kind: "light", reduction: Math.max(reduction, final.lightReduction), week: weeks - weekFromEnd + 1, weeks };
  }
  if (weekFromEnd > weeks || reduction <= 0) return null;
  return { kind: "taper", reduction, week: weeks - weekFromEnd + 1, weeks };
}

const BLOCKING = new Set(["event", "recovery", "rest"]);
const RANK = { event: 5, recovery: 4, rest: 3, light: 2, taper: 1 };

// The strongest effect on a date from any of the events: blocked days first, then the biggest cut.
// Returns { ...effect, event } or null.
export function dayEffect(events, allRules, iso) {
  let best = null;
  for (const event of events) {
    const effect = eventEffect(event, rulesFor(event, allRules), iso);
    if (!effect) continue;
    const better =
      !best ||
      RANK[effect.kind] > RANK[best.kind] ||
      (RANK[effect.kind] === RANK[best.kind] && (effect.reduction || 0) > (best.reduction || 0));
    if (better) best = { ...effect, event };
  }
  return best;
}

// When an event is closer than its full taper: { daysUntil, taperDays, fitsDays } or null.
export function partialTaper(event, allRules, today) {
  const rules = rulesFor(event, allRules);
  const taperDays = rules.weeks.length * 7;
  const daysUntil = daysBetween(today, event.date);
  // Today counts: an event 10 days away leaves today plus the 9 days after it to taper.
  if (taperDays === 0 || daysUntil >= taperDays || daysUntil < 0) return null;
  return { daysUntil, taperDays, fitsDays: daysUntil };
}

// A sentence for the member about a partial taper, or null.
export function partialTaperMessage(event, allRules, today) {
  const p = partialTaper(event, allRules, today);
  if (!p) return null;
  const rules = rulesFor(event, allRules);
  const weeks = rules.weeks.length;
  const name = eventLabel(event);
  if (p.daysUntil === 0) return `${name} is today, so there's no time left to taper. Good luck!`;
  const full = `${weeks}-week taper`;
  if (p.daysUntil === 1) return `${name} is tomorrow, so only the day before is adjusted, not the full ${full}.`;
  return `${name} is ${p.daysUntil} days away, so only ${p.fitsDays} of the ${p.taperDays} days of the ${full} fit. Your workouts from today on are adjusted.`;
}

// ---- Schedule ---------------------------------------------------------------------------------
export const slotKey = (week, day) => `${week}:${day}`;

// The member's remaining workouts in order: [{ week, day, label, perWeek }].
function remainingSessions(program) {
  if (!program?.joined || program.completedAt) return [];
  const out = [];
  for (const week of getActiveWeeks(program)) {
    if (week.week < (program.currentWeek || 1)) continue;
    const days = getDaysForWeek(program, week);
    const done = new Set(program.completedDays?.[week.week] || []);
    for (const d of days) {
      if (!done.has(d.day)) out.push({ week: week.week, day: d.day, label: d.label, perWeek: Math.max(1, days.length) });
    }
  }
  return out;
}

// Lays the program's remaining workouts on dates from `today`, around the program's events.
//   events    the member's events (all of them; only this program's are used)
//   allRules  mergeRules(...) (falls back to the file defaults per type)
// Returns {
//   sessions: [{ date, week, day, label, adjustment }],   adjustment = null or
//       { kind: "taper" | "light", reduction, intensity, volumeBasis, week, weeks, event }
//   bySlot:   Map slotKey -> session
//   days:     Map date -> { kind, event, ... } for every date an event touches (taper, light,
//             rest, event, recovery), from today on
// }
export function buildSchedule({ program, events, allRules, today, horizonDays = MAX_DAYS_AHEAD }) {
  const mine = activeEvents((events || []).filter((e) => e.programId && e.programId === program?.id), today, allRules);
  const days = new Map();
  for (let i = 0; i <= horizonDays; i++) {
    const iso = addDays(today, i);
    const effect = dayEffect(mine, allRules, iso);
    if (effect) days.set(iso, effect);
    // Past the last event's recovery: nothing more to mark.
    if (!effect && mine.every((e) => iso > eventEndsOn(e, allRules))) break;
  }

  const sessions = [];
  const bySlot = new Map();
  let t = 0; // days from today, fractional
  for (const s of remainingSessions(program)) {
    let offset = Math.floor(t);
    while (offset <= horizonDays && BLOCKING.has(days.get(addDays(today, offset))?.kind)) offset++;
    if (offset > horizonDays) break;
    if (offset > Math.floor(t)) t = offset;
    const date = addDays(today, offset);
    const effect = days.get(date);
    const adjustment =
      effect && (effect.kind === "taper" || effect.kind === "light")
        ? {
            kind: effect.kind,
            reduction: effect.reduction,
            week: effect.week,
            weeks: effect.weeks,
            intensity: rulesFor(effect.event, allRules).intensity,
            volumeBasis: rulesFor(effect.event, allRules).volumeBasis,
            event: effect.event,
          }
        : null;
    const session = { date, week: s.week, day: s.day, label: s.label, adjustment };
    sessions.push(session);
    bySlot.set(slotKey(s.week, s.day), session);
    t += 7 / s.perWeek;
  }
  return { sessions, bySlot, days };
}

// What the member reads on an adjusted day.
export function adjustmentBadge(adjustment, today) {
  if (!adjustment) return null;
  return `Adjusted for your ${eventLabel(adjustment.event)} on ${formatDate(adjustment.event.date, { today, weekday: false })}`;
}

export function adjustmentDetail(adjustment) {
  if (!adjustment) return null;
  const what = adjustment.volumeBasis === "mileage" ? "mileage" : "volume";
  const head =
    adjustment.kind === "light"
      ? `Light day: ${adjustment.reduction}% less ${what}.`
      : `Taper week ${adjustment.week} of ${adjustment.weeks}: ${adjustment.reduction}% less ${what}.`;
  const note = adjustment.kind === "light" ? LIGHT_DAY_NOTE : INTENSITY_NOTES[adjustment.intensity] || "";
  return `${head} ${note}`.trim();
}

// ---- Scaling a day's workout --------------------------------------------------------------------
const isCount = (v) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && /^\s*\d+\s*$/.test(v));

function roundFor(unit, n) {
  const u = (unit || "").toLowerCase();
  if (/^(km|k|mi|mile|miles)$/.test(u)) return Math.max(0.1, Math.round(n * 10) / 10);
  if (/^(m|meters?|metres?)$/.test(u)) return n >= 200 ? Math.max(50, Math.round(n / 50) * 50) : Math.max(5, Math.round(n / 5) * 5);
  if (/^(s|sec|secs|seconds?)$/.test(u)) return Math.max(5, Math.round(n / 5) * 5);
  if (/^(yd|yds|yards?|cal|cals|calories)$/.test(u)) return Math.max(1, Math.round(n));
  return Math.max(1, Math.round(n));
}

// Scales every number in a prescription string ("250m", "8-10", "30 min", "2 x 400 m"), keeping
// the units. Returns null when there's nothing to scale. `unitsOnly`: only numbers with a distance
// or time unit (for mileage).
const NUM = /(\d+(?:\.\d+)?)(\s*)(km|k|mi|miles?|meters?|metres?|m|yds?|yards?|cals?|calories|min|mins|minutes?|sec|secs|seconds?|s|h|hrs?|hours?)?\b/gi;
export function scaleQuantity(str, factor, { unitsOnly = false } = {}) {
  if (typeof str !== "string" || !/\d/.test(str)) return null;
  let changed = false;
  const out = str.replace(NUM, (match, num, space, unit) => {
    if (unitsOnly && !unit) return match;
    const next = roundFor(unit, Number(num) * factor);
    if (next === Number(num)) return match;
    changed = true;
    return `${next}${space}${unit || ""}`;
  });
  return changed ? out : null;
}

// One exercise with less volume. Keeps `adjustedFrom` (the original) when something changed.
export function scaleItem(item, reduction, volumeBasis = "sets", intensity = "keep") {
  if (!item || reduction <= 0) return item;
  const factor = 1 - reduction / 100;
  const next = { ...item };
  let changed = false;
  if (isCount(item.sets) && Number(item.sets) > 1) {
    const sets = Math.max(1, Math.round(Number(item.sets) * factor));
    if (sets < Number(item.sets)) {
      next.sets = sets;
      changed = true;
    }
  }
  // No sets to cut: shorten the distance or time (mileage), or cut the reps (volume). Mileage
  // looks at distances/times first, so "4 x 400m" in reps loses distance, not the "4".
  if (!changed) {
    const mileage = volumeBasis === "mileage";
    const tries = mileage
      ? [["reps", true], ["duration", true], ["reps", false]]
      : [["reps", false], ["duration", false]];
    for (const [field, unitsOnly] of tries) {
      const scaled = scaleQuantity(item[field], factor, { unitsOnly });
      if (scaled) {
        next[field] = scaled;
        changed = true;
        break;
      }
    }
  }
  if (intensity === "reduce" && item.intensity && item.intensity !== "Easy") {
    next.intensity = "Easy";
    changed = true;
  }
  if (!changed) return item;
  next.adjustedFrom = { sets: item.sets, reps: item.reps, duration: item.duration, intensity: item.intensity, rest: item.rest };
  return next;
}

// A day's content ({ warmup, exercises, cooldown, ... }) adjusted for a session's taper. Only the
// main exercises change; the warm-up and cooldown stay as they are.
export function adjustDay(content, adjustment) {
  if (!content || !adjustment || !(adjustment.reduction > 0)) return content;
  return {
    ...content,
    exercises: (content.exercises || []).map((it) => scaleItem(it, adjustment.reduction, adjustment.volumeBasis, adjustment.intensity)),
  };
}
