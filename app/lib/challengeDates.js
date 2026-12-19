// Challenge window helpers, shared by client UI and the /api/challenges routes (no "use client").
// Dates are stored as display strings ("Nov 30, 2026"). A challenge is open from midnight starting
// its startDate until midnight after its endDate, in CHALLENGE_TIME_ZONE (challengeTimeZone.js),
// so the server and every member's device agree on it. Challenges that carry exact `startsAt` /
// `endsAt` timestamps (ms) use those instead: the running mileage goals do (runningGoals.js).
import { zonedDate, zonedMidnight } from "@/app/lib/challengeTimeZone";

const DAY_MS = 24 * 60 * 60 * 1000;

// "Nov 30, 2026" -> the instant that day starts in CHALLENGE_TIME_ZONE, or null.
function parseDay(str) {
  const t = new Date(str);
  if (Number.isNaN(t.getTime())) return null;
  // Read the calendar date the string names (as parsed in this runtime), then place it in the
  // challenge time zone.
  return zonedMidnight(t.getFullYear(), t.getMonth() + 1, t.getDate());
}

// The instant the day after `str` starts in CHALLENGE_TIME_ZONE, or null (DST-safe: not +24h).
function parseDayAfter(str) {
  const t = new Date(str);
  if (Number.isNaN(t.getTime())) return null;
  const next = new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate() + 1));
  return zonedMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

export function challengeEndsAt(challenge) {
  if (Number.isFinite(challenge.endsAt)) return challenge.endsAt;
  return parseDayAfter(challenge.endDate);
}

export function isChallengeEnded(challenge, now = Date.now()) {
  const endsAt = challengeEndsAt(challenge);
  return endsAt != null && now >= endsAt;
}

export function challengeStartsAt(challenge) {
  return Number.isFinite(challenge.startsAt) ? challenge.startsAt : parseDay(challenge.startDate);
}

export function isChallengeOpen(challenge, now = Date.now()) {
  const start = challengeStartsAt(challenge);
  return (start == null || now >= start) && !isChallengeEnded(challenge, now);
}

// Hasn't started yet?
export function isChallengeNotStarted(challenge, now = Date.now()) {
  const start = challengeStartsAt(challenge);
  return start != null && now < start;
}

// "Ends today" / "Ends in 3 days" / "Ended"
export function endsInLabel(challenge, now = Date.now()) {
  const endsAt = challengeEndsAt(challenge);
  if (endsAt == null) return "";
  if (now >= endsAt) return "Ended";
  const days = Math.ceil((endsAt - now) / DAY_MS);
  return days <= 1 ? "Ends today" : `Ends in ${days} days`;
}

// The day a challenge starts, for "Your moment starts …": the weekday ("Monday") for weekly
// challenges, which always start that week, and the date ("Jan 1") for the rest.
export function startDayLabel(challenge) {
  if (!challenge.startDay) return challenge.startLabel || challenge.startDate || "";
  const [y, m, d] = challenge.startDay.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  return challenge.period === "weekly"
    ? day.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })
    : day.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// Whether an activity on `day` (YYYY-MM-DD, Central) falls inside the challenge: on or after the
// day it starts, before it ends, and not in the future. Used for app screenshots' activity dates.
export function isDayInChallenge(challenge, day, now = Date.now()) {
  const m = typeof day === "string" && day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const dayStart = zonedMidnight(Number(m[1]), Number(m[2]), Number(m[3]));
  if (dayStart == null || dayStart > now) return false;
  const start = challengeStartsAt(challenge);
  const end = challengeEndsAt(challenge);
  if (start != null) {
    const s = zonedDate(start);
    if (dayStart < zonedMidnight(s.y, s.m, s.d)) return false;
  }
  return end == null || dayStart < end;
}
