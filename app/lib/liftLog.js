// Olympic Weightlifting: personal PR tracking. No "use client": the server and the app share it.
//
// Each lift + rep max is one personal challenge ("Snatch" → 1RM | 3RM, with the format picker,
// app/lib/challengeFormats.js). Members join it, then log their lifts: the weight (kg or lb, stored
// in kg), the day, their bodyweight (optional) and a video (optional). There's no leaderboard; each
// lift + rep max keeps the member's PR history and a progress chart, and earns badges.
//
// PRs:
//   - The first log of a lift + rep max is the baseline: no PR, no points.
//   - After that, a log is a PR when it beats the best so far by at least MIN_PR_KG.
// Monthly PR points:
//   - PR_POINTS once per calendar month (Central time) when the member hits at least one PR that
//     month, in any lift, WITH A VIDEO (at most VIDEO_MAX_SECONDS: the plates loaded at the start,
//     the lift, then the one-time code at the end). A video PR is logged on the day it's lifted.
//   - PRs without a video are saved, but earn nothing.
//   - PR videos go through the duplicate checks, the admin review (REVIEW_PR_VIDEOS), compression
//     and the video retention job like every challenge video.
//   - REVIEW_PR_VIDEOS on: the month's points are pending until an admin approves a PR video from
//     that month. Off: earned straight away; a rejected video takes them back (unless another of the
//     month's PR videos still counts).
// Everything stays behind the Olympic Weightlifting launch switch (challengeCategories.js).
//
// Results live with the challenge records in Redis, like every other log: no table, no migration.

export const MIN_PR_KG = 1;
export const PR_POINTS = 5;
export const REVIEW_PR_VIDEOS = true;
export const VIDEO_MAX_SECONDS = 60;
export const SAFETY_NOTE = "Lift with a spotter or safety arms on squats, and bail safely.";
export const LIFT_CATEGORY = "Olympic Weightlifting";

// The lifts and their rep maxes. Snatch and Clean & Jerk: 1RM and 3RM only. A rep max that doesn't
// apply can be switched off in Admin > Challenges > Templates > Formats.
export const LIFTS = [
  // Easiest to hardest (the order they're listed in).
  { key: "strict-press", name: "Strict Press", rms: [1, 3, 5, 10] },
  { key: "push-press", name: "Push Press", rms: [1, 3, 5, 10] },
  { key: "back-squat", name: "Back Squat", rms: [1, 3, 5, 10] },
  { key: "front-squat", name: "Front Squat", rms: [1, 3, 5, 10] },
  { key: "jerk", name: "Jerk", rms: [1, 3, 5, 10] },
  { key: "clean", name: "Clean", rms: [1, 3, 5, 10] },
  { key: "clean-jerk", name: "Clean & Jerk", rms: [1, 3] },
  { key: "snatch", name: "Snatch", rms: [1, 3] },
];
// Complexes the admin defines (Admin > Challenges > Templates), saved in challenge_templates
// "challenge_tests" (testCatalog.js): a name, its movements and these rep maxes.
export const COMPLEX_RMS = [1, 3];

// Badges, counted over every lift.
export const PR_COUNT_BADGES = [1, 5, 10];
export const BADGES = [
  { key: "pr-1", title: "First PR", detail: "Your first PR in any lift" },
  { key: "pr-5", title: "5 PRs", detail: "Five PRs across your lifts" },
  { key: "pr-10", title: "10 PRs", detail: "Ten PRs across your lifts" },
  { key: "bw-snatch", title: "Bodyweight Snatch", detail: "A snatch at or above your logged bodyweight" },
  { key: "bw-clean-jerk", title: "Bodyweight Clean & Jerk", detail: "A clean & jerk at or above your logged bodyweight" },
];

export const LIMITS = { minKg: 1, maxKg: 500, minBodyweightKg: 30, maxBodyweightKg: 250, backfillDays: 730 };
export const LB_PER_KG = 2.20462262;
export const toKg = (value, unit) => (unit === "lb" ? Number(value) / LB_PER_KG : Number(value));
export const roundKg = (kg) => Math.round(kg * 10) / 10;
export const formatKg = (kg) => `${Number(kg).toLocaleString("en-US", { maximumFractionDigits: 1 })} kg`;
export const formatLb = (kg) => `${Math.round(kg * LB_PER_KG)} lb`;

export const isLiftLog = (c) => Boolean(c?.liftLog);
export const monthOf = (day) => String(day || "").slice(0, 7);

// A log as stored: { id, value (kg), date, at, lift: { entered: { weight, unit }, bodyweightKg,
// video?: { path, seconds, reviewStatus, reviewedAt, expiredAt }, rejected? } }.
// Rejected logs (an admin rejected the video) don't count toward anything.
const counts = (l) => !l.lift?.rejected;
const order = (a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at);

// The history in order, each log marked:
//   baseline  the first log
//   pr        beat the best before it by at least MIN_PR_KG
//   best      the best before it (null for the baseline)
// Returns { entries (oldest first), best, prs }.
export function liftHistory(logs = []) {
  const entries = [];
  let best = null;
  for (const l of [...logs].filter(counts).sort(order)) {
    const baseline = best == null;
    const pr = !baseline && l.value >= best + MIN_PR_KG - 1e-9;
    entries.push({ ...l, baseline, pr, previousBest: best });
    if (best == null || l.value > best) best = l.value;
  }
  return { entries, best, prs: entries.filter((e) => e.pr).length };
}

// A PR that can earn the month's points: it has a video that isn't rejected.
export const hasPrVideo = (e) => e.pr && Boolean(e.lift?.video) && !e.lift?.rejected;
export const videoApproved = (e) => e.lift?.video?.reviewStatus === "approved";

// For one member, across every lift challenge (`records`: [{ challenge, logs }]):
//   months  { "YYYY-MM": { earned: bool, pending: bool, logs: [...] } } where `earned` means a
//           PR video from that month counts now (approved, or review off) and `pending` means one
//           waits for the admin
//   prs     every PR
//   badges  the badges earned (keys of BADGES)
export function liftSummary(records) {
  const months = {};
  const prs = [];
  const badges = new Set();
  for (const { challenge, logs } of records) {
    const { entries } = liftHistory(logs);
    for (const e of entries) {
      if (e.pr) prs.push({ challengeId: challenge.id, ...e });
      if (hasPrVideo(e)) {
        const m = (months[monthOf(e.date)] ||= { earned: false, pending: false, logs: [] });
        m.logs.push({ challengeId: challenge.id, logId: e.id });
        if (!REVIEW_PR_VIDEOS || videoApproved(e)) m.earned = true;
        else if (!e.lift.video.reviewStatus) m.pending = true;
      }
      const bw = e.lift?.bodyweightKg;
      const lift = challenge.liftLog?.lift;
      if (bw && e.value >= bw && (lift === "snatch" || lift === "clean-jerk")) badges.add(`bw-${lift}`);
    }
  }
  for (const n of PR_COUNT_BADGES) if (prs.length >= n) badges.add(`pr-${n}`);
  for (const m of Object.values(months)) if (m.earned) m.pending = false;
  return { months, prs, badges: BADGES.filter((b) => badges.has(b.key)).map((b) => b.key) };
}

// Points data: one award per month, `lift-pr:YYYY-MM`.
export const monthAwardKey = (month) => `lift-pr:${month}`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
// What a rejected PR video costs (INVALID_PENALTY in server/challengeStore.js), for the admin's warning.
export const INVALID_PENALTY_NOTE = "1 point";
