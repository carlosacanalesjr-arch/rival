// The one time zone every challenge runs on. No "use client": the server (which decides when a
// challenge is open) and the app share it, so everyone sees the same start and end.
//
//   Running mileage goals: weeks start Monday 00:00 and months on the 1st at 00:00 here
//                          (app/lib/runningGoals.js).
//   Every other challenge: open from 00:00 on its startDate until 00:00 after its endDate here
//                          (app/lib/challengeDates.js).
export const CHALLENGE_TIME_ZONE = "America/Chicago";

// The calendar date (y, m 1-12, d) it is in CHALLENGE_TIME_ZONE at `ms`.
export function zonedDate(ms) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CHALLENGE_TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  })
    .formatToParts(new Date(ms))
    .reduce((acc, p) => ({ ...acc, [p.type]: Number(p.value) }), {});
  return { y: parts.year, m: parts.month, d: parts.day };
}

// How far CHALLENGE_TIME_ZONE is ahead of UTC at `ms`, in ms.
function zoneOffset(ms) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: CHALLENGE_TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  })
    .formatToParts(new Date(ms))
    .reduce((acc, x) => ({ ...acc, [x.type]: Number(x.value) }), {});
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

// The instant midnight starts on (y, m, d) in CHALLENGE_TIME_ZONE (DST-safe).
export function zonedMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d);
  let at = guess - zoneOffset(guess);
  at = guess - zoneOffset(at);
  return at;
}

// The instant (ms) a wall-clock time (y, m, d, h, min) happens in CHALLENGE_TIME_ZONE (DST-safe).
export function zonedTime(y, m, d, h = 0, min = 0) {
  const guess = Date.UTC(y, m - 1, d, h, min);
  let at = guess - zoneOffset(guess);
  at = guess - zoneOffset(at);
  return at;
}

// "YYYY-MM-DDTHH:MM" (Central wall clock) -> ms, or null.
export function centralInputToMs(text) {
  const m = typeof text === "string" && text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  return zonedTime(y, mo, d, h, mi);
}

// ms -> "YYYY-MM-DDTHH:MM" on the Central wall clock (what a datetime-local input shows).
export function msToCentralInput(ms) {
  if (!Number.isFinite(ms)) return "";
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: CHALLENGE_TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .formatToParts(new Date(ms))
    .reduce((acc, x) => ({ ...acc, [x.type]: x.value }), {});
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
