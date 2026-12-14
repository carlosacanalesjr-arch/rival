// Server-only. Programs ↔ challenges (app/lib/programChallenges.js): which program days a member
// checked off today (for the daily "log it" reminder) and how often they've said "Not now" to a
// program's challenge suggestion. Both live in Redis, so nothing here needs a database migration.
import { getRedis, programWorkoutsKey, challengeSuggestionDismissalsKey, dailyReminderSentKey } from "@/app/lib/kv";
import { getProgram, isComingSoon } from "@/app/lib/programsData";
import { canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { challengeToday, runDay } from "@/app/lib/runningGoals";
import { getChallenge, notify } from "@/app/lib/server/challengeStore";
import { getUserSupabase } from "@/app/lib/server/auth";
import {
  LOGGABLE_KINDS,
  PROGRAM_LOG_REMINDER_DELAY_HOURS,
  SUGGESTION_MAX_DISMISSALS,
  linkWords,
  linkedChallengeCategory,
} from "@/app/lib/programChallenges";

const TWO_DAYS_SECONDS = 60 * 60 * 48;
const HOUR_MS = 60 * 60 * 1000;

// A program members can train in that's linked to a challenge category, or null.
export function linkedProgram(programId) {
  const program = typeof programId === "string" ? getProgram(programId) : null;
  if (!program || isComingSoon(program) || !linkedChallengeCategory(program.category)) return null;
  return program;
}

// Analytics: the member was shown a program's challenge suggestion, tapped "Not now", or joined
// from it. Saved as the member in challenge_suggestion_events
// (20261221000000_challenge_analytics.sql). Best effort and never throws: before the migration is
// run it's simply not recorded.
export async function recordSuggestionEvent(request, userId, { programId, category, event, challengeId = null }) {
  try {
    const { error } = await getUserSupabase(request)
      .from("challenge_suggestion_events")
      .insert({ user_id: userId, program_id: programId, challenge_category: category, event, challenge_id: challengeId });
    if (error && !["PGRST205", "42P01"].includes(error.code)) console.error("Couldn't record a suggestion event", error);
  } catch (err) {
    console.error("Couldn't record a suggestion event", err);
  }
}

// Records (or, when unchecked, forgets) that the member checked off a day of `program` today.
export async function recordProgramWorkout(userId, program, done, now = Date.now()) {
  const redis = getRedis();
  const key = programWorkoutsKey(userId, challengeToday(now));
  if (done) {
    await redis.hset(key, { [program.id]: { at: now } });
    await redis.expire(key, TWO_DAYS_SECONDS);
  } else {
    await redis.hdel(key, program.id);
  }
}

// programId -> { count, day } for every program the member has dismissed a suggestion for.
export async function getSuggestionDismissals(userId) {
  return (await getRedis().hgetall(challengeSuggestionDismissalsKey(userId))) || {};
}

export async function dismissSuggestion(userId, program, now = Date.now()) {
  const redis = getRedis();
  const key = challengeSuggestionDismissalsKey(userId);
  const current = (await redis.hget(key, program.id)) || { count: 0 };
  const next = { count: Math.min(SUGGESTION_MAX_DISMISSALS, (current.count || 0) + 1), day: challengeToday(now) };
  await redis.hset(key, { [program.id]: next });
  return next;
}

// Did the member log anything for `day` to this participant record (a run or a training log)?
const loggedOn = (p, day) => (p.runs || []).some((r) => runDay(r) === day) || (p.logs || []).some((l) => l.date === day);

// Part of the daily challenge reminder (Settings → Notifications): a member who checked off a day
// of a linked program today, is in an open challenge it can be logged to, and hasn't logged
// anything to those challenges for today gets one reminder per challenge category per day, at
// least PROGRAM_LOG_REMINDER_DELAY_HOURS after the check-off. `records` are the member's
// participant records. Returns the ids of the challenges this covers today, so the general daily
// reminder doesn't nag about the same challenges as well.
export async function sendDueProgramLogReminders(userId, records, { isAdmin = false } = {}, now = Date.now()) {
  const covered = new Set();
  const redis = getRedis();
  const day = challengeToday(now);
  const workouts = (await redis.hgetall(programWorkoutsKey(userId, day))) || {};

  // Challenge category -> the most recent program checked off in it today.
  const byCategory = new Map();
  for (const [programId, { at } = {}] of Object.entries(workouts)) {
    const program = linkedProgram(programId);
    if (!program || !Number.isFinite(at)) continue;
    const category = linkedChallengeCategory(program.category);
    if (!canOpenChallengeCategory(category, isAdmin)) continue;
    const latest = byCategory.get(category);
    if (!latest || at > latest.at) byCategory.set(category, { program, at });
  }

  for (const [category, { program, at }] of byCategory) {
    const matching = records
      .map((p) => ({ p, challenge: getChallenge(p.challengeId) }))
      .filter(
        ({ p, challenge }) =>
          challenge &&
          challenge.category === category &&
          LOGGABLE_KINDS.has(challenge.kind) &&
          !p.disqualified &&
          isChallengeOpen(challenge, now)
      );
    if (matching.length === 0) continue;
    for (const { challenge } of matching) covered.add(challenge.id);
    if (matching.some(({ p }) => loggedOn(p, day))) continue;
    if (now - at < PROGRAM_LOG_REMINDER_DELAY_HOURS * HOUR_MS) continue;

    // Claim it first so two app loads at once can't both send it.
    const first = await redis.set(dailyReminderSentKey(userId, `program-${category}`, day), 1, { nx: true, ex: TWO_DAYS_SECONDS });
    if (!first) continue;
    const words = linkWords(category);
    const target = matching[0].challenge;
    await notify(userId, {
      title: `Log today's ${words.noun}`,
      body:
        matching.length === 1
          ? `You checked off a ${program.title} workout today. Log your ${words.noun} so it counts toward ${target.title}.`
          : `You checked off a ${program.title} workout today. Log your ${words.noun} so it counts toward your ${category} challenges.`,
      action: { type: "open_challenge", challengeId: target.id, log: true, label: words.logLabel },
    });
  }
  return covered;
}
