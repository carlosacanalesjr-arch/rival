// Server-only. Safety Prep practice assessments and readiness badges (rules in app/lib/safetyPrep.js).
// Imported only from app/api/** route handlers.
//
// safetyPrepKey(userId) holds one JSON value:
//   { following: [agency keys], group: { sex, age } | null, attempts: [...], badges: { key: ISO time } }
// An attempt: { id, agency, assessment, date, at, results: { eventKey: value } } (self-reported).
// Badges also count the member's Fitness Challenge results (their participant records), so a
// 1.5-mile run time logged there earns Sub-12 as well.
//
// Changes run under the member's user lock (locks.js).
import { randomUUID } from "node:crypto";
import { getRedis, PARTICIPANTS_KEY, safetyPrepKey } from "@/app/lib/kv";
import { notify, participantKey } from "@/app/lib/server/challengeStore";
import { withUserLock } from "@/app/lib/server/locks";
import { CATALOG_FIRST_MONTH } from "@/app/lib/testCatalog";
import { zonedDate } from "@/app/lib/challengeTimeZone";
import {
  EXERCISES,
  MAX_ATTEMPTS,
  earnedBadges,
  exerciseBests,
  getAgency,
  meets,
  readinessBadges,
  safetyConfig,
  visibleAgencies,
} from "@/app/lib/safetyPrep";

export class SafetyError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const EMPTY = { following: [], group: null, attempts: [], badges: {} };

export async function readSafetyRecord(userId) {
  const raw = await getRedis().get(safetyPrepKey(userId));
  const r = raw && typeof raw === "object" ? raw : typeof raw === "string" ? JSON.parse(raw) : {};
  return {
    following: Array.isArray(r.following) ? r.following : [],
    group: r.group && typeof r.group === "object" ? r.group : null,
    attempts: Array.isArray(r.attempts) ? r.attempts : [],
    badges: r.badges && typeof r.badges === "object" ? r.badges : {},
  };
}

const save = (userId, record) => getRedis().set(safetyPrepKey(userId), JSON.stringify({ ...EMPTY, ...record }));

// Every month the catalog's challenges have run, up to this one (Central).
function catalogMonths(now = Date.now()) {
  const { y, m } = zonedDate(now);
  const last = `${y}-${String(m).padStart(2, "0")}`;
  const out = [];
  let [cy, cm] = CATALOG_FIRST_MONTH.split("-").map(Number);
  while (`${cy}-${String(cm).padStart(2, "0")}` <= last && out.length < 240) {
    out.push(`${cy}-${String(cm).padStart(2, "0")}`);
    cm += 1;
    if (cm > 12) {
      cm = 1;
      cy += 1;
    }
  }
  return out;
}

// The member's best Fitness Challenge result per exercise: { exercise: value }.
export async function challengeBests(userId) {
  const months = catalogMonths();
  const wanted = EXERCISES.filter((e) => e.challenge).flatMap((e) => months.map((month) => ({ e, id: `${e.challenge}-${month}` })));
  if (!wanted.length) return {};
  const rows = await getRedis().hmget(PARTICIPANTS_KEY, ...wanted.map((w) => participantKey(w.id, userId)));
  const list = Array.isArray(rows) ? rows : wanted.map((w) => rows?.[participantKey(w.id, userId)]);
  const out = {};
  wanted.forEach(({ e }, i) => {
    const raw = list[i];
    const p = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!p || p.disqualified) return;
    const values = [...(Array.isArray(p.logs) ? p.logs.map((l) => Number(l.value)) : []), ...(p.score != null && !p.logs?.length ? [Number(p.score)] : [])].filter(Number.isFinite);
    for (const v of values) if (out[e.key] == null || meets(e.better, v, out[e.key])) out[e.key] = v;
  });
  return out;
}

// Announce badges earned since last time and remember them (under the lock).
async function settleBadges(userId, record, group) {
  const cfg = safetyConfig();
  const bests = await challengeBests(userId);
  const now = earnedBadges({ attempts: record.attempts, following: record.following, group, challengeBests: bests }, cfg);
  const titles = Object.fromEntries(readinessBadges(cfg.thresholds).map((b) => [b.key, b.title]));
  const fresh = now.filter((k) => !record.badges[k]);
  if (fresh.length) {
    const at = new Date().toISOString();
    record.badges = { ...record.badges, ...Object.fromEntries(fresh.map((k) => [k, at])) };
    for (const k of fresh) {
      await notify(userId, { title: `Badge earned: ${titles[k] || k}`, body: "Academy Readiness · Safety Prep", action: { type: "open_challenges" } }).catch(() => {});
    }
  }
  return { fresh, bests };
}

// What the member sees: their record, the group their standards use, bests and badges.
export async function safetyStatus(userId, profileGroup) {
  const record = await readSafetyRecord(userId);
  const group = record.group || profileGroup;
  const fromChallenges = await challengeBests(userId);
  const bests = exerciseBests(record.attempts, safetyConfig(), fromChallenges);
  // Badges earned since the last visit (a Fitness Challenge result counts too).
  const pending = earnedBadges({ attempts: record.attempts, following: record.following, group, challengeBests: fromChallenges }).some((k) => !record.badges[k]);
  return { following: record.following, group, savedGroup: record.group, profileGroup, attempts: record.attempts, badges: record.badges, bests, pending };
}

// Whatever changes, re-checks the badges (badges once earned are kept).
export async function changeSafety(userId, profileGroup, change) {
  return withUserLock(userId, async () => {
    const record = await readSafetyRecord(userId);
    const result = change(record) || {};
    const { fresh } = await settleBadges(userId, record, record.group || profileGroup);
    await save(userId, record);
    return { ...result, newBadges: fresh };
  });
}

// ---------------------------------------------------------------------------------------------
// Checking what members send.
// ---------------------------------------------------------------------------------------------
const VALUE_LIMITS = { time: [0.1, 7200], reps: [0, 2000], meters: [0, 100000], level: [100, 2116], pass: [0, 1] };

// A typed result in an event's measure, checked: the value to keep, or null if it isn't one.
export function cleanMeasureValue(measure, v) {
  const n = Number(v);
  const [min, max] = VALUE_LIMITS[measure] || [0, 100000];
  const whole = measure !== "time";
  if (!Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n))) return null;
  if (measure === "level" && n % 100 > 16) return null;
  return measure === "time" ? Math.round(n * 10) / 10 : n;
}

export function cleanResults(assessment, raw) {
  const out = {};
  for (const e of assessment.events) {
    const v = raw?.[e.key];
    if (v == null || v === "") continue;
    const clean = cleanMeasureValue(e.measure, v);
    if (clean == null) throw new SafetyError(e.measure === "level" && Number(v) % 100 > 16 ? `Check the shuttle for ${e.label}.` : `Check your result for ${e.label}.`);
    out[e.key] = clean;
  }
  if (!Object.keys(out).length) throw new SafetyError("Enter at least one result.");
  return out;
}

export function newAttempt(record, { agencyKey, assessmentKey, date, results }) {
  const agency = getAgency(agencyKey);
  if (!agency || agency.hidden) throw new SafetyError("That agency isn't listed.", 404);
  const assessment = agency.assessments.find((a) => a.key === assessmentKey);
  if (!assessment || !assessment.events.length) throw new SafetyError("That assessment isn't set up yet.", 404);
  const clean = cleanResults(assessment, results);
  if (record.attempts.length >= MAX_ATTEMPTS) record.attempts.shift();
  const attempt = { id: randomUUID().slice(0, 8), agency: agency.key, assessment: assessment.key, date, at: new Date().toISOString(), results: clean };
  record.attempts.push(attempt);
  record.attempts.sort((a, b) => (a.date === b.date ? a.at.localeCompare(b.at) : a.date.localeCompare(b.date)));
  return attempt;
}

export const isListedAgency = (key) => visibleAgencies().some((a) => a.key === key);
