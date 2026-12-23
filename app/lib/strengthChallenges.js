// Strength challenges, all in one place. No "use client": the server (which enforces the rules) and
// the app share it. The category's launch switch is in app/lib/challengeCategories.js.
//
// Two types:
//   training      Personal challenges, for accountability. No points, no leaderboard. Members log
//                 their number with a photo (a timer screenshot, say); reaching the target earns a
//                 completion badge on their profile. Each has a plan (sets / reps / rest): the one
//                 here is the default, and you can change it at /admin/strength (saved in the
//                 database once supabase/migrations/20261217000000_strength_challenges.sql is run).
//   competitive   Points + leaderboard, monthly (COMPETITIVE_STRENGTH_TEMPLATES below). Joining and
//                 submitting a video are worth 2 points, pending until the video is in (that's
//                 finishing); +15 / +10 / +5 for 1st / 2nd / 3rd when the month ends (challengePoints.js).
//                 Every result needs a video (rules below). The top 3 go to the review queue at
//                 /admin/strength, and placement points are paid only once you approve a result.
//                 Rejecting one marks it invalid (it loses every point from the challenge, plus 1).
//
// To add a training challenge, copy one and give it a new `id` (lowercase letters, numbers
// and dashes). Don't change an id once members have joined it: their progress is stored under it.
// Dates are YYYY-MM-DD, Central time, both days included. Members can join any time before a
// challenge ends (including before it starts); logging and submitting open on the start day. To run one again next month, add a copy
// with a new id and new dates (so results and badges from each run stay separate).
//
// Training targets:
//   { kind: "once" }                    log it once to complete it ("100 push-ups for time")
//   { kind: "daily", perDay, days }     at least `perDay` on `days` days in a row
//   { kind: "total", total }            add up to `total` over the challenge
//   { kind: "best", better, milestones } a personal test: the best log counts ("higher" or
//                                       "lower"); a badge on the first log and at each milestone

import { zonedDate } from "@/app/lib/challengeTimeZone";
import { formatGroupFor, secondsLabel, secondsShort } from "@/app/lib/challengeFormats";
import { formatKg, liftHistory } from "@/app/lib/liftLog";
import { formatLevel } from "@/app/lib/safetyPrep";
import { CLOSES_ON, DAILY_CHALLENGES, FINISH_LINE, OPENS_ON, SAFETY_TIP, TOTAL_DAYS, progressFor } from "@/app/lib/hundredDays";

// Video rules for competitive challenges. MAX_VIDEO_MB must match file_size_limit for the
// challenge-videos bucket in the migration (52428800 = 50 MB). 50 MB is also the largest upload
// Supabase's free plan allows; a 1-minute phone video at 1080p is usually 30–60 MB.
export const MAX_VIDEO_SECONDS = 90;
export const MAX_VIDEO_MB = 50;
export const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;
export const VIDEO_BUCKET = "challenge-videos";
export const VIDEO_TYPES = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

export const VIDEO_RULES = [
  "Your full body is in frame for the whole set, side-on so the depth is clear.",
  "A timer is visible in the video, or count every rep out loud.",
  "One continuous take: no cuts, edits or speed changes.",
  `Up to ${MAX_VIDEO_SECONDS} seconds and ${MAX_VIDEO_MB} MB. Film in 1080p or 720p if it's too big.`,
];

// The push-up standard both training and competitive challenges use.
const PUSH_UP_STANDARD = [
  "Hands about shoulder-width apart, body in a straight line from head to heels.",
  "Lower until your chest is a fist's height from the floor (or lower).",
  "Press back up to full lockout. Reps without full depth or lockout don't count.",
  "Resting in the top position is fine; resting on the floor ends the set.",
];

export const STRENGTH_CHALLENGES = [
  // --- Training ---------------------------------------------------------------------------------
  {
    id: "strength-100-pushups-for-time",
    type: "training",
    title: "100 Push-Ups for Time",
    summary: "Do 100 push-ups as fast as you can. Break them up however you need.",
    description: "100 push-ups, as fast as you can, broken into as many sets as you need. Log your finishing time.",
    goal: "100 push-ups",
    startDay: "2027-01-01",
    endDay: "2027-01-31",
    log: "time", // members log their finishing time
    target: { kind: "once" },
    standard: PUSH_UP_STANDARD,
    plan: {
      steps: [
        { name: "Warm-up: arm circles + incline push-ups", sets: "2", reps: "10", rest: "30 sec" },
        { name: "Push-ups (break into sets)", sets: "As needed", reps: "100 total", rest: "As short as you can" },
      ],
      notes: "Start the timer on your first rep and stop it on your 100th. Pace the first 50 so you don't hit failure early.",
    },
  },
  {
    id: "strength-50-pushups-7-days",
    type: "training",
    title: "50 Push-Ups a Day for 7 Days",
    summary: "50 push-ups every day for 7 days in a row.",
    description: "Do at least 50 push-ups a day, 7 days in a row. Log each day's push-ups with a photo.",
    goal: "50 a day, 7 days in a row",
    startDay: "2027-01-01",
    endDay: "2027-01-31",
    log: "reps",
    target: { kind: "daily", perDay: 50, days: 7 },
    standard: PUSH_UP_STANDARD,
    plan: {
      steps: [{ name: "Push-ups", sets: "5", reps: "10", rest: "60 sec" }],
      notes: "Split them across the day if you like: every push-up you log that day counts.",
    },
  },
  {
    id: "strength-500-pushups-month",
    type: "training",
    title: "500 Push-Ups This Month",
    summary: "Add up 500 push-ups over the month, at your own pace.",
    description: "Log your push-ups as you go. Every set counts toward 500 by the end of the month.",
    goal: "500 push-ups",
    startDay: "2027-01-01",
    endDay: "2027-01-31",
    log: "reps",
    target: { kind: "total", total: 500 },
    standard: PUSH_UP_STANDARD,
    plan: {
      steps: [{ name: "Push-ups", sets: "4", reps: "5–10", rest: "90 sec" }],
      notes: "About 20 a day gets you there. Three or four sessions a week works too.",
    },
  },
];

// The 100-day personal daily challenges (push-ups, air squats, burpees): rolling start, each
// member's 100 days begin the day they join. Their versions, goals, rest passes, strict mode,
// milestones and reminder times are in app/lib/hundredDays.js.
for (const d of DAILY_CHALLENGES) {
  const miles = d.unitShort === "mi";
  STRENGTH_CHALLENGES.push({
    id: d.id,
    type: "training",
    ...(d.category ? { category: d.category } : {}),
    title: d.title,
    summary: miles
      ? "Your 100 days start the day you join. Run your miles every day; every run you log counts, here and toward your running mileage challenges."
      : `Your 100 days start the day you join. Log your ${d.exercise} through the day until you hit your goal.`,
    description: miles
      ? `Pick ${d.versions.map((v) => `${v.label} (${v.detail.replace(/ a day$/, "")})`).join(" or ")} and cover that distance every day for 100 days. Several runs in a day add up.`
      : `Pick ${d.versions.map((v) => `${v.label} (${v.detail.replace(/ a day$/, "")})`).join(", ").replace(/, ([^,]*)$/, " or $1")} and hit that number every day for 100 days. Log sets through the day; every set counts toward today's goal.`,
    goal: "Your daily goal, 100 days in a row",
    startDay: OPENS_ON,
    endDay: CLOSES_ON,
    log: "reps",
    logUnit: d.exercise,
    ...(d.decimals ? { logDecimals: true } : {}),
    target: { kind: "hundred-days", days: TOTAL_DAYS },
    rolling: true,
    hundredDays: true,
    exercise: d.exercise,
    duration: "100 Days",
    startLabel: "the day you join",
    safetyTip: d.safetyTip || SAFETY_TIP,
    badgeTitle: `${d.title} — Completed`,
    badgeDetail: FINISH_LINE,
    standard: d.standard === "push-ups" ? PUSH_UP_STANDARD : d.standard,
    plan: miles
      ? { steps: [{ name: "Run", sets: "1 or more runs", reps: "Your daily miles", rest: "Until tomorrow" }], notes: d.safetyTip }
      : {
          steps: [{ name: `${d.short}, spread through the day`, sets: "As many as you need", reps: "Your daily goal", rest: "Hours, if you like" }],
          notes: SAFETY_TIP,
        },
  });
}

// ---------------------------------------------------------------------------------------------
// Everything below turns the list above into challenges the rest of the app understands.
// ---------------------------------------------------------------------------------------------

export const TRAINING_KIND = "strength-training";
export const COMPETITIVE_KIND = "strength-competitive";
export const isTrainingChallenge = (c) => c?.kind === TRAINING_KIND;
export const isCompetitiveStrength = (c) => c?.kind === COMPETITIVE_KIND;
// Results an admin reviews (top 3) before placement points, with best-of attempts: every
// competitive video test, plus the photo time trials (fastest 400m / mile / 5K, testCatalog.js).
export const reviewsTopResults = (c) => isCompetitiveStrength(c) || Boolean(c?.photoTimeTrial);

// Most logs one member can add to one training challenge.
export const MAX_LOGS_PER_CHALLENGE = 200;
// Largest single log: reps, or seconds for a timed one.
export const MAX_LOG_VALUE = { reps: 2000, time: 4 * 60 * 60 };

// "2026-12-01" -> "Dec 1, 2026" (the display format every other challenge uses).
function displayDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// 754 -> "12:34"; 3723 -> "1:02:03".
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// What one log counts: "push-ups" for the built-in ones, the unit for custom ones ("reps", "miles").
export const logUnitWord = (challenge) => challenge?.logUnit || "push-ups";

export function formatLogValue(challenge, value) {
  if (challenge.log === "weight") return formatKg(value);
  if (challenge.log === "level") return formatLevel(value);
  return challenge.log === "time"
    ? formatDuration(value)
    : `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${logUnitWord(challenge)}`;
}

function durationLabel(c) {
  const [y1, m1, d1] = c.startDay.split("-").map(Number);
  const [y2, m2, d2] = c.endDay.split("-").map(Number);
  const days = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1;
  if (days <= 7) return `${days} Day${days === 1 ? "" : "s"}`;
  if (days <= 14) return "2 Weeks";
  return days <= 31 ? "1 Month" : `${Math.round(days / 7)} Weeks`;
}

function toChallenge(c) {
  const training = c.type === "training";
  return {
    ...c,
    category: c.category || "Strength",
    kind: training ? TRAINING_KIND : COMPETITIVE_KIND,
    startDate: displayDay(c.startDay),
    endDate: displayDay(c.endDay),
    // "Jan 1": shown on cards and buttons before it starts ("Starts Jan 1").
    startLabel: c.startLabel || displayDay(c.startDay).replace(/, \d{4}$/, ""),
    duration: c.duration || durationLabel(c),
    unit: training ? (c.log === "time" ? "time" : c.logUnit || "push-ups") : "push-ups",
    prize: c.prize || (training ? "Completion badge" : "Leaderboard feature"),
    participants: 0,
    progress: 0,
    leaderboard: [],
    accent: training ? "from-slate-600 to-slate-800" : "from-rival-red to-rival-red-dim",
    badgeTitle: c.badgeTitle || `${c.title} — Completed`,
    badgeDetail: c.badgeDetail || `${c.category || "Strength"} · ${c.goal} · ${displayDay(c.startDay)} – ${displayDay(c.endDay)}`,
  };
}

// ---------------------------------------------------------------------------------------------
// COMPETITIVE: these run every month (the 1st to the last day, Central), created automatically
// like the Running challenges: this month's and next month's show, and members can join either.
// One video per member per challenge; they can replace it until the month ends.
// ---------------------------------------------------------------------------------------------
export const COMPETITIVE_STRENGTH_TEMPLATES = [
  {
    key: "max-pushups-30s",
    title: "Max Push-Ups in 30 Seconds",
    summary: "As many push-ups as you can in 30 seconds, on video.",
    description: "Set a 30-second timer and do as many push-ups as you can. Film the whole set and submit your count.",
    goal: "Most push-ups in 30 seconds",
    seconds: 30,
  },
  {
    key: "max-pushups-60s",
    title: "Max Push-Ups in 1 Minute",
    summary: "As many push-ups as you can in 1 minute, on video.",
    description: "Set a 1-minute timer and do as many push-ups as you can. Film the whole set and submit your count.",
    goal: "Most push-ups in 1 minute",
    seconds: 60,
  },
  // Max-rep tests with a typed rep count and the one-time code in the video (MAX_REP_MOVEMENTS
  // below): `movement` picks the movement standard the admin writes, `maxReps` the highest count
  // accepted. The video can run `seconds` + MAX_REP_VIDEO_EXTRA (35 s / 65 s), for the code.
  {
    key: "max-air-squats-30s",
    movement: "air-squats",
    title: "Max Air Squats – 30 Seconds",
    summary: "As many air squats as you can in 30 seconds, on video.",
    description: "Set a 30-second timer and do as many air squats as you can. Film the full set and your one-time code, and submit your rep count.",
    goal: "Most air squats in 30 seconds",
    seconds: 30,
    maxReps: 80,
  },
  {
    key: "max-air-squats-60s",
    movement: "air-squats",
    title: "Max Air Squats – 1 Minute",
    summary: "As many air squats as you can in 1 minute, on video.",
    description: "Set a 1-minute timer and do as many air squats as you can. Film the full set and your one-time code, and submit your rep count.",
    goal: "Most air squats in 1 minute",
    seconds: 60,
    maxReps: 150,
  },
  {
    key: "max-burpees-30s",
    movement: "burpees",
    title: "Max Burpees – 30 Seconds",
    summary: "As many burpees as you can in 30 seconds, on video.",
    description: "Set a 30-second timer and do as many burpees as you can. Film the full set and your one-time code, and submit your rep count.",
    goal: "Most burpees in 30 seconds",
    seconds: 30,
    maxReps: 30,
  },
  {
    key: "max-burpees-60s",
    movement: "burpees",
    title: "Max Burpees – 1 Minute",
    summary: "As many burpees as you can in 1 minute, on video.",
    description: "Set a 1-minute timer and do as many burpees as you can. Film the full set and your one-time code, and submit your rep count.",
    goal: "Most burpees in 1 minute",
    seconds: 60,
    maxReps: 60,
  },
];

// The max-rep tests' movements. Their movement standard is written by the admin (on the challenge
// page, or Admin > Challenges > Templates), saved in challenge_templates under "strength_max_tests"
// (supabase/migrations/20270106000000_strength_max_tests_and_pins.sql), and shown before members
// record. One text per movement, shared by its 30-second and 1-minute tests.
export const MAX_REP_MOVEMENTS = {
  "air-squats": { name: "Air Squats", noun: "air squats" },
  burpees: { name: "Burpees", noun: "burpees" },
};
export const MAX_REP_VIDEO_EXTRA = 5;
export const MAX_REP_STANDARD_MAX = 2000;
// Before this month the max-rep tests don't run (YYYY-MM).
export const MAX_REP_FIRST_MONTH = "2027-01";

const maxRepSettings = { movements: {} };
const cleanStandard = (v) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, MAX_REP_STANDARD_MAX) : "");

export function cleanMaxRepSettings(raw) {
  return {
    movements: Object.fromEntries(Object.keys(MAX_REP_MOVEMENTS).map((k) => [k, { movementStandard: cleanStandard(raw?.movements?.[k]?.movementStandard) }])),
  };
}

// `current` with one movement's text changed.
export function mergeMaxRepSettings(current, movement, patch) {
  const base = cleanMaxRepSettings(current);
  if (!MAX_REP_MOVEMENTS[movement] || typeof patch?.movementStandard !== "string") return base;
  return cleanMaxRepSettings({ movements: { ...base.movements, [movement]: { movementStandard: patch.movementStandard } } });
}

export function applyMaxRepOverrides(raw) {
  Object.assign(maxRepSettings, cleanMaxRepSettings(raw));
}

export const maxRepMovementStandard = (movement) => maxRepSettings.movements[movement]?.movementStandard || "";
export const isMaxRepTest = (c) => Boolean(c?.maxRepTest);
// The first month they run (YYYY-MM). January 2027 keeps the ids it launched with
// ("strength-max-pushups-30s"), so anyone who already joined stays joined; later months add the
// month ("strength-max-pushups-30s-2027-02").
export const COMPETITIVE_FIRST_MONTH = "2027-01";

export const strengthChallenges = STRENGTH_CHALLENGES.map(toChallenge);

// The templates above as written, so Admin > Challenges > Templates can show and reset to them.
// Saved changes (title, summary, description, goal, seconds) are applied in place.
export const DEFAULT_COMPETITIVE_TEMPLATES = JSON.parse(JSON.stringify(COMPETITIVE_STRENGTH_TEMPLATES));
export const COMPETITIVE_TEMPLATE_FIELDS = ["title", "summary", "description", "goal", "seconds"];

export function cleanCompetitiveOverride(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const [f, max] of [["title", 80], ["summary", 200], ["description", 1000], ["goal", 80]]) {
    if (typeof raw[f] === "string" && raw[f].trim()) out[f] = raw[f].trim().slice(0, max);
  }
  const seconds = Math.round(Number(raw.seconds));
  if (Number.isFinite(seconds) && seconds >= 5 && seconds <= MAX_VIDEO_SECONDS) out.seconds = seconds;
  return out;
}

export function applyCompetitiveOverrides(overrides = {}) {
  COMPETITIVE_STRENGTH_TEMPLATES.forEach((t, i) => {
    const base = DEFAULT_COMPETITIVE_TEMPLATES[i];
    for (const f of Object.keys(t)) delete t[f];
    Object.assign(t, JSON.parse(JSON.stringify(base)), cleanCompetitiveOverride(overrides?.[base.key]) || {});
  });
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad2 = (n) => String(n).padStart(2, "0");
const COMPETITIVE_ID = /^strength-([a-z0-9-]+?)(?:-(\d{4})-(\d{2}))?$/;

// The max-rep tests' extra fields (typed rep count, video limit, code, movement standard).
function maxRepFields(template) {
  const movement = MAX_REP_MOVEMENTS[template.movement];
  const seconds = template.seconds;
  const span = seconds === 60 ? "1 minute" : `${seconds} seconds`;
  const videoMaxSeconds = seconds + MAX_REP_VIDEO_EXTRA;
  return {
    maxRepTest: { test: template.key, movement: template.movement, seconds },
    unit: movement.noun,
    minScore: 1,
    maxScore: template.maxReps,
    videoMaxSeconds,
    settingsKey: "strength_max_tests",
    settingsGroup: template.movement,
    movementStandard: maxRepMovementStandard(template.movement),
    standard: [
      `Set a ${span} timer; only reps finished before it ends count.`,
      `One continuous take of the full set, side-on, with your whole body in view.`,
      `End by showing your one-time code on screen (paper or another phone) or saying it out loud. At most ${videoMaxSeconds} seconds in all.`,
    ],
  };
}

// The max-rep tests (with a `movement`) always have the month in their id, and start in
// MAX_REP_FIRST_MONTH; only Max Push-Ups has a January id without it.
const firstMonthOf = (template) => (template.movement ? MAX_REP_FIRST_MONTH : COMPETITIVE_FIRST_MONTH);

function competitiveFor(template, y, m) {
  const month = `${y}-${pad2(m)}`;
  if (month < firstMonthOf(template)) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const legacy = !template.movement && month === COMPETITIVE_FIRST_MONTH;
  const challenge = toChallenge({
    ...template,
    id: legacy ? `strength-${template.key}` : `strength-${template.key}-${month}`,
    type: "competitive",
    title: `${template.title} · ${MONTH_NAMES[m - 1]}`,
    startDay: `${month}-01`,
    endDay: `${month}-${pad2(last)}`,
    period: "monthly",
    standard: PUSH_UP_STANDARD,
  });
  // One challenge per movement with a format per timer (app/lib/challengeFormats.js).
  const formatKey = template.key.match(/-(\d+s)$/)?.[1] || template.key;
  const formatGroup = formatGroupFor({
    base: `strength-${template.key.replace(/-\d+s$/, "")}`,
    name: template.movement ? `Max ${MAX_REP_MOVEMENTS[template.movement].name}` : "Max Push-Ups",
    month,
    formatKey,
    label: secondsLabel(template.seconds),
    short: secondsShort(template.seconds),
    order: template.seconds,
  });
  return template.movement
    ? { ...challenge, ...maxRepFields(template), formatGroup, badgeDetail: `Strength · ${template.goal} · ${challenge.startDate} – ${challenge.endDate}` }
    : { ...challenge, formatGroup };
}

// The competitive challenge for an id (any month), or null.
export function getCompetitiveStrengthChallenge(id) {
  const match = typeof id === "string" && id.match(COMPETITIVE_ID);
  if (!match) return null;
  const [, key, y, m] = match;
  const template = COMPETITIVE_STRENGTH_TEMPLATES.find((t) => t.key === key);
  if (!template) return null;
  if (!y) {
    if (template.movement) return null;
    const [fy, fm] = COMPETITIVE_FIRST_MONTH.split("-").map(Number);
    return competitiveFor(template, fy, fm);
  }
  const month = Number(m);
  if (month < 1 || month > 12 || (!template.movement && `${y}-${m}` === COMPETITIVE_FIRST_MONTH)) return null;
  return competitiveFor(template, Number(y), month);
}

export const isCompetitiveStrengthId = (id) => Boolean(getCompetitiveStrengthChallenge(id));

// This month's and next month's competitive challenges (Central), none before the first month.
export function currentCompetitiveStrengthChallenges(now = Date.now()) {
  const { y, m } = zonedDate(now);
  const next = m === 12 ? [y + 1, 1] : [y, m + 1];
  return [[y, m], next].flatMap(([yy, mm]) => COMPETITIVE_STRENGTH_TEMPLATES.map((t) => competitiveFor(t, yy, mm))).filter(Boolean);
}

// The day a log counts for (YYYY-MM-DD).
const logDay = (log) => log.date;

function consecutiveBest(days) {
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const day of sorted) {
    const [y, m, d] = day.split("-").map(Number);
    const t = Date.UTC(y, m - 1, d);
    run = prev != null && t - prev === 86400000 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

// A member's progress on a training challenge from their logs:
//   { completed, percent (0-100), score (what the cards show as their number), label }
// `p`: the member's participation, for the rolling 100-day challenge (app/lib/hundredDays.js),
// whose progress also depends on the day they started, their version and today's date.
export function trainingProgress(challenge, logs = [], p = null, now = Date.now()) {
  const target = challenge.target || { kind: "once" };
  if (target.kind === "hundred-days") {
    const hundred = progressFor(p ? { ...p, logs } : null, now);
    if (!hundred) return { completed: false, percent: 0, score: null, label: "Not started", hundred: null };
    return {
      completed: hundred.completed,
      percent: hundred.percent,
      score: hundred.daysDone,
      label: hundred.completed ? "100 / 100 days" : `Day ${hundred.day} of ${target.days} · Today: ${hundred.todayTotal}/${hundred.goal}`,
      hundred,
    };
  }
  if (target.kind === "daily") {
    const perDay = new Map();
    for (const log of logs) perDay.set(logDay(log), (perDay.get(logDay(log)) || 0) + log.value);
    const goodDays = [...perDay].filter(([, total]) => total >= target.perDay).map(([day]) => day);
    const streak = consecutiveBest(goodDays);
    return {
      completed: streak >= target.days,
      percent: Math.min(100, Math.floor((streak / target.days) * 100)),
      score: streak,
      label: `${Math.min(streak, target.days)} / ${target.days} days in a row`,
    };
  }
  if (target.kind === "total") {
    const total = logs.reduce((sum, l) => sum + l.value, 0);
    return {
      completed: total >= target.total,
      percent: Math.min(100, Math.floor((total / target.total) * 100)),
      score: total,
      label: `${total.toLocaleString("en-US", { maximumFractionDigits: 2 })} / ${target.total.toLocaleString()} ${logUnitWord(challenge)}`,
    };
  }
  // lift: Olympic Weightlifting PR tracking (app/lib/liftLog.js). Ongoing: never "completed" (no
  // goal to reach); the PR badges are counted across every lift (liftSummary).
  if (target.kind === "lift") {
    const { best, prs } = liftHistory(logs);
    if (best == null) return { completed: false, percent: 0, score: null, label: "Not logged yet" };
    return { completed: false, percent: 100, score: best, label: `Best: ${formatKg(best)}${prs ? ` · ${prs} PR${prs === 1 ? "" : "s"}` : " · baseline set"}`, prs };
  }
  // best: the member's best log (personal tests, app/lib/testCatalog.js): longest or most for a hold
  // or a set, fastest for a carry. Logging once earns the badge; `milestones` (seconds or reps)
  // earn a badge each as the best reaches them.
  if (target.kind === "best") {
    if (logs.length === 0) return { completed: false, percent: 0, score: null, label: "Not logged yet", milestones: [] };
    const values = logs.map((l) => l.value);
    const best = target.better === "lower" ? Math.min(...values) : Math.max(...values);
    const milestones = (target.milestones || []).filter((m) => best >= m);
    const next = (target.milestones || []).find((m) => best < m);
    return {
      completed: true,
      percent: target.milestones?.length ? Math.min(100, Math.floor((milestones.length / target.milestones.length) * 100)) : 100,
      score: best,
      label: `Best: ${formatLogValue(challenge, best)}${next ? ` · next badge ${formatLogValue(challenge, next)}` : ""}`,
      milestones,
    };
  }
  // once: the best (fastest, for a timed one) log.
  if (logs.length === 0) return { completed: false, percent: 0, score: null, label: "Not logged yet" };
  const values = logs.map((l) => l.value);
  const best = challenge.log === "time" ? Math.min(...values) : Math.max(...values);
  return { completed: true, percent: 100, score: best, label: `Best: ${formatLogValue(challenge, best)}` };
}

// What a "log" entry asks for, for the log form.
export function logPrompt(challenge) {
  if (challenge.logPromptText) return challenge.logPromptText;
  if (challenge.log === "time") return "Your finishing time";
  const word = logUnitWord(challenge);
  const Word = word[0].toUpperCase() + word.slice(1);
  if (challenge.target?.kind === "daily") return `${Word} (every log that day adds up)`;
  return `${Word} in this set or session`;
}
