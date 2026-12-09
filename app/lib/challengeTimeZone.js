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
