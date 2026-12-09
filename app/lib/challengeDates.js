// Challenge window helpers, shared by client UI and the /api/challenges routes (no "use client").
// Dates are stored as display strings ("Nov 30, 2026"). A challenge is open from the start of its
// startDate through the END of its endDate (i.e. until midnight starting the next day), in the
// runtime's local timezone — the server (UTC on Vercel) is the authority for joins/submits.
// Challenges that carry exact `startsAt` / `endsAt` timestamps (ms) use those instead: the
// running mileage goals do (app/lib/runningGoals.js), so their weeks and months turn over at
// midnight in their own time zone for everyone.
const DAY_MS = 24 * 60 * 60 * 1000;

function parseDay(str) {
  const t = new Date(str).getTime();
  return Number.isNaN(t) ? null : t;
}

export function challengeEndsAt(challenge) {
  if (Number.isFinite(challenge.endsAt)) return challenge.endsAt;
  const end = parseDay(challenge.endDate);
  return end == null ? null : end + DAY_MS;
}

export function isChallengeEnded(challenge, now = Date.now()) {
  const endsAt = challengeEndsAt(challenge);
  return endsAt != null && now >= endsAt;
}

export function isChallengeOpen(challenge, now = Date.now()) {
  const start = Number.isFinite(challenge.startsAt) ? challenge.startsAt : parseDay(challenge.startDate);
  return (start == null || now >= start) && !isChallengeEnded(challenge, now);
}

// "Ends today" / "Ends in 3 days" / "Ended"
export function endsInLabel(challenge, now = Date.now()) {
  const endsAt = challengeEndsAt(challenge);
  if (endsAt == null) return "";
  if (now >= endsAt) return "Ended";
  const days = Math.ceil((endsAt - now) / DAY_MS);
  return days <= 1 ? "Ends today" : `Ends in ${days} days`;
}
