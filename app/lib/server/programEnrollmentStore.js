// Server-only. Each member's program enrollment and progress, kept in Redis so it survives
// reloads and follows them across devices. Imported only from app/api/** route handlers.
//
// One record per member per program (programEnrollmentsKey hash, field = program id):
//   { joined, currentWeek, completedDays: { [week]: [day, ...] }, enrolledLevel, enrolledFocus,
//     roundsCompletedAtLevel, hasCompletedLevel, updatedAt }
// The app works out progress (ProgramsContext.js) and saves the whole record after each change;
// the server checks every field against the program before storing it. `updatedAt` is the app's
// clock at the change: an older save arriving late never overwrites a newer one.
//
// Enrolled counts: programMembersKey(programId) is the set of members enrolled right now.
import { getRedis, programEnrollmentsKey, programMembersKey } from "@/app/lib/kv";
import { withUserLock } from "@/app/lib/server/locks";
import { getLevelOrder, programs } from "@/app/lib/programsData";

export const PROGRAM_FIELDS = [
  "joined",
  "currentWeek",
  "completedDays",
  "enrolledLevel",
  "enrolledFocus",
  "roundsCompletedAtLevel",
  "hasCompletedLevel",
];

const MAX_DAYS_PER_WEEK = 7;
const MAX_ROUNDS = 100;

// Programs whose progress can be saved: the week-based ones (Pilates has its own access rules).
export const saveablePrograms = () => programs.filter((p) => p.kind !== "pilates" && p.duration > 0);

function levelsFor(program) {
  return program.levels ? Object.keys(program.levels) : getLevelOrder(program.category);
}

// A clean record for `program`, or null if `input` isn't a valid one.
export function sanitizeEnrollment(program, input) {
  if (!input || typeof input !== "object") return null;
  const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

  const joined = input.joined === true;
  const currentWeek = input.currentWeek ?? 0;
  if (!int(currentWeek, 0, program.duration)) return null;

  const completedDays = {};
  for (const [weekKey, days] of Object.entries(input.completedDays || {})) {
    const week = Number(weekKey);
    if (!int(week, 1, program.duration) || !Array.isArray(days)) return null;
    const unique = [...new Set(days)];
    if (unique.length > MAX_DAYS_PER_WEEK || !unique.every((d) => int(d, 1, MAX_DAYS_PER_WEEK))) return null;
    if (unique.length) completedDays[week] = unique.sort((a, b) => a - b);
  }

  const enrolledLevel = input.enrolledLevel ?? null;
  if (enrolledLevel !== null && !levelsFor(program).includes(enrolledLevel)) return null;
  const enrolledFocus = input.enrolledFocus ?? null;
  if (enrolledFocus !== null && !(program.focusOptions || []).includes(enrolledFocus)) return null;

  const roundsCompletedAtLevel = input.roundsCompletedAtLevel ?? 0;
  if (!int(roundsCompletedAtLevel, 0, MAX_ROUNDS)) return null;

  const updatedAt = Number(input.updatedAt);
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return null;

  return {
    joined,
    currentWeek,
    completedDays,
    enrolledLevel,
    enrolledFocus,
    roundsCompletedAtLevel,
    hasCompletedLevel: input.hasCompletedLevel === true,
    updatedAt,
  };
}

export async function getEnrollments(userId) {
  return (await getRedis().hgetall(programEnrollmentsKey(userId))) || {};
}

export async function getEnrolledCounts() {
  const redis = getRedis();
  const list = saveablePrograms();
  const sizes = await Promise.all(list.map((p) => redis.scard(programMembersKey(p.id))));
  return Object.fromEntries(list.map((p, i) => [p.id, sizes[i] || 0]));
}

// Stores the record unless a newer one is already saved. Returns { record, enrolledCount }, where
// record is whatever is stored afterwards (the caller's, or the newer one that won).
export async function saveEnrollment(userId, program, record) {
  const redis = getRedis();
  return withUserLock(userId, async () => {
    const key = programEnrollmentsKey(userId);
    const existing = await redis.hget(key, program.id);
    const stored = existing && existing.updatedAt > record.updatedAt ? existing : record;
    if (stored === record) await redis.hset(key, { [program.id]: record });
    if (stored.joined) await redis.sadd(programMembersKey(program.id), userId);
    else await redis.srem(programMembersKey(program.id), userId);
    return { record: stored, enrolledCount: (await redis.scard(programMembersKey(program.id))) || 0 };
  });
}
