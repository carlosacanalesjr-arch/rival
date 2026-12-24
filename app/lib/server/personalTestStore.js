// Server-only. The Kairos Ready Test (app/lib/readyTest.js) and HYROX sims (app/lib/hyroxSims.js):
// each member's record, one JSON value per feature in Redis:
//   readyTestKey(userId)  { group: { sex, age } | null, attempts: [{ id, date, at, results }], badges }
//   hyroxSimsKey(userId)  { logs: [{ id, sim, date, at, division, total, splits }], badges }
// Badges once earned are kept (and announced once). Changes run under the member's user lock.
// Imported only from app/api/** route handlers.
import { randomUUID } from "node:crypto";
import { getRedis, hyroxSimsKey, readyTestKey } from "@/app/lib/kv";
import { notify } from "@/app/lib/server/challengeStore";
import { withUserLock } from "@/app/lib/server/locks";
import { cleanMeasureValue } from "@/app/lib/server/safetyPrepStore";
import { READY_MAX_ATTEMPTS, nextRetest, readyBadgeTitle, readyBadges, readyConfig } from "@/app/lib/readyTest";
import { DIVISIONS, SIM_LIMITS, SIM_TIME_LIMITS, getSim, segmentsFor, simBadgeTitle, simsConfig } from "@/app/lib/hyroxSims";

export class PersonalTestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function read(key) {
  const raw = await getRedis().get(key);
  return raw && typeof raw === "object" ? raw : typeof raw === "string" ? JSON.parse(raw) : {};
}
const write = (key, value) => getRedis().set(key, JSON.stringify(value));
const newId = () => randomUUID().slice(0, 8);
const sortByDay = (list) => list.sort((a, b) => (a.date === b.date ? a.at.localeCompare(b.at) : a.date.localeCompare(b.date)));

async function announce(userId, titles, body) {
  for (const title of titles) {
    await notify(userId, { title: `Badge earned: ${title}`, body, action: { type: "open_challenges" } }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------
// Kairos Ready Test
// ---------------------------------------------------------------------------------------------
export async function readReady(userId) {
  const r = await read(readyTestKey(userId));
  return {
    group: r.group && typeof r.group === "object" ? r.group : null,
    attempts: Array.isArray(r.attempts) ? r.attempts : [],
    badges: r.badges && typeof r.badges === "object" ? r.badges : {},
  };
}

export async function readyStatus(userId, profileGroup) {
  const record = await readReady(userId);
  const group = record.group || profileGroup;
  const pending = readyBadges(record.attempts, group).some((k) => !record.badges[k]);
  return {
    group,
    savedGroup: record.group,
    profileGroup,
    attempts: record.attempts,
    badges: record.badges,
    nextRetest: nextRetest(record.attempts),
    pending,
  };
}

// Applies `change(record)` and records (and announces) badges earned since last time.
export function changeReady(userId, profileGroup, change) {
  return withUserLock(userId, async () => {
    const record = await readReady(userId);
    const result = change(record) || {};
    const earned = readyBadges(record.attempts, record.group || profileGroup);
    const fresh = earned.filter((k) => !record.badges[k]);
    if (fresh.length) {
      const at = new Date().toISOString();
      record.badges = { ...record.badges, ...Object.fromEntries(fresh.map((k) => [k, at])) };
      await announce(userId, fresh.map(readyBadgeTitle), "Kairos Ready Test");
    }
    await write(readyTestKey(userId), record);
    return { ...result, newBadges: fresh };
  });
}

export function addReadyAttempt(record, { date, results }) {
  const cfg = readyConfig();
  const clean = {};
  for (const e of cfg.events) {
    const v = results?.[e.key];
    if (v == null || v === "") continue;
    const value = cleanMeasureValue(e.measure, v);
    if (value == null) throw new PersonalTestError(`Check your result for ${e.label}.`);
    clean[e.key] = value;
  }
  if (!Object.keys(clean).length) throw new PersonalTestError("Enter at least one result.");
  if (record.attempts.length >= READY_MAX_ATTEMPTS) record.attempts.shift();
  const attempt = { id: newId(), date, at: new Date().toISOString(), results: clean };
  record.attempts.push(attempt);
  sortByDay(record.attempts);
  return attempt;
}

// ---------------------------------------------------------------------------------------------
// HYROX sims
// ---------------------------------------------------------------------------------------------
export async function readSims(userId) {
  const r = await read(hyroxSimsKey(userId));
  return {
    logs: Array.isArray(r.logs) ? r.logs : [],
    badges: r.badges && typeof r.badges === "object" ? r.badges : {},
  };
}

export function changeSims(userId, change) {
  return withUserLock(userId, async () => {
    const record = await readSims(userId);
    const result = change(record) || {};
    const cfg = simsConfig();
    const fresh = [...new Set(record.logs.map((l) => l.sim))].filter((k) => getSim(k) && !record.badges[k]);
    if (fresh.length) {
      const at = new Date().toISOString();
      record.badges = { ...record.badges, ...Object.fromEntries(fresh.map((k) => [k, at])) };
      await announce(userId, fresh.map((k) => simBadgeTitle(cfg.sims[k])), "HYROX simulation");
    }
    await write(hyroxSimsKey(userId), record);
    return { ...result, newBadges: fresh };
  });
}

export function addSimLog(record, { sim: simKey, date, division, total, splits }) {
  const sim = getSim(simKey);
  if (!sim || sim.hidden) throw new PersonalTestError("That simulation isn't available.", 404);
  if (!DIVISIONS.some((d) => d.key === division)) throw new PersonalTestError("Pick your division (Open or Pro).");
  const t = Number(total);
  if (!Number.isInteger(t) || t < SIM_TIME_LIMITS.min || t > SIM_TIME_LIMITS.max) throw new PersonalTestError("Enter your total time (h:mm:ss or mm:ss).");
  const clean = {};
  let sum = 0;
  for (const seg of segmentsFor(sim)) {
    const v = splits?.[seg.key];
    if (v == null || v === "") continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > SIM_TIME_LIMITS.max) throw new PersonalTestError(`Check your split for ${seg.label}.`);
    clean[seg.key] = n;
    sum += n;
  }
  // Splits can't add up to more than the total (a few seconds' leeway for rounding).
  if (sum > t + 5) throw new PersonalTestError("Your splits add up to more than your total time.");
  if (record.logs.length >= SIM_LIMITS.logs) record.logs.shift();
  const log = { id: newId(), sim: simKey, date, at: new Date().toISOString(), division, total: t, splits: clean };
  record.logs.push(log);
  sortByDay(record.logs);
  return log;
}
