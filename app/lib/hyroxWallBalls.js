// HYROX Wall Ball tests, all in one place. No "use client": the server (which enforces the rules)
// and the app share it. They sit in the HYROX category, so they stay behind its launch switch in
// app/lib/challengeCategories.js (trainers/admins can open them before launch).
//
// Every test runs every month (the 1st to the last day, Central), created automatically like the
// HYROX machine tests: this month's and next month's show. Each test is its own challenge
// ("Wall Balls – 30 Seconds · January").
//
// They work like the other competitive challenges (same kind: finish points, pending points, top-3
// video review at /admin/strength, disputes, the one-time code, the duplicate check, any number of
// attempts with the best counting, video compression and deletion), with:
//   - divisions: Open and Pro. Members pick one when they join (and can switch until their first
//     result). Each has its own ball weight (men / women) and target height (men / women), entered
//     in Admin > Challenges > Templates and shown before members record.
//   - a typed rep count (most reps wins)
//   - a video that starts on the ball's weight label, then the full set, then the one-time code
//     shown or said at the end
//   - a leaderboard per division (Open, Pro), each with the Men / Women and age-group views
//     (display only, app/lib/leaderboardDivisions.js)
//
// To add or remove a test, add or remove a line below. A test's `key` is part of the challenge id
// ("hyrox-wallballs-30s-2027-01"): don't change it once members have joined.

import { COMPETITIVE_KIND } from "@/app/lib/strengthChallenges";
import { zonedDate } from "@/app/lib/challengeTimeZone";
import { formatGroupFor, secondsLabel, secondsShort } from "@/app/lib/challengeFormats";

export const WALL_BALL_TESTS = [
  { key: "30s", seconds: 30, videoMaxSeconds: 50, maxReps: 40, title: "Wall Balls – 30 Seconds" },
  { key: "1min", seconds: 60, videoMaxSeconds: 80, maxReps: 70, title: "Wall Balls – 1 Minute" },
];

export const WALL_BALL_DIVISIONS = [
  { key: "open", label: "Open" },
  { key: "pro", label: "Pro" },
];

// Placement points (15 / 10 / 5):
//   "division": the top 3 in Open AND the top 3 in Pro (the default)
//   "overall":  the top 3 across both divisions
// The top-3 video review follows the same setting.
export const WALL_BALL_PLACEMENT_POINTS = "division";

// The first month they run (YYYY-MM).
export const WALL_BALLS_FIRST_MONTH = "2027-01";

const TEXT_MAX = 40;
export const MOVEMENT_STANDARD_MAX = 2000;

// The admin's edits (challenge_templates "hyrox_wall_balls"; supabase/migrations/
// 20270104000000_wall_balls_dead_ball.sql): { movementStandard, divisions: { open: { weightMen,
// weightWomen, targetMen, targetWomen }, pro: { … } } }. Applied in place on the server and in
// the app like the other template edits.
const DIVISION_FIELDS = ["weightMen", "weightWomen", "targetMen", "targetWomen"];
const settings = { movementStandard: "", divisions: {} };

const cleanText = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");

export function cleanWallBallSettings(raw) {
  const divisions = {};
  for (const d of WALL_BALL_DIVISIONS) {
    divisions[d.key] = Object.fromEntries(DIVISION_FIELDS.map((f) => [f, cleanText(raw?.divisions?.[d.key]?.[f], TEXT_MAX)]));
  }
  return { movementStandard: cleanText(raw?.movementStandard, MOVEMENT_STANDARD_MAX), divisions };
}

// `current` with the fields given changed: { movementStandard?, divisions?: { open?: {…}, pro?: {…} } }.
export function mergeWallBallSettings(current, patch) {
  const base = cleanWallBallSettings(current);
  const divisions = { ...base.divisions };
  for (const d of WALL_BALL_DIVISIONS) {
    const p = patch?.divisions?.[d.key];
    if (p) divisions[d.key] = { ...divisions[d.key], ...Object.fromEntries(DIVISION_FIELDS.filter((f) => typeof p[f] === "string").map((f) => [f, p[f]])) };
  }
  return cleanWallBallSettings({
    movementStandard: typeof patch?.movementStandard === "string" ? patch.movementStandard : base.movementStandard,
    divisions,
  });
}

export function applyWallBallOverrides(raw) {
  Object.assign(settings, cleanWallBallSettings(raw));
}

export const wallBallSettings = () => cleanWallBallSettings(settings);
export const isWallBallTest = (c) => Boolean(c?.wallBallTest);
export const isWallBallDivision = (key) => WALL_BALL_DIVISIONS.some((d) => d.key === key);
export const wallBallDivisionLabel = (key) => WALL_BALL_DIVISIONS.find((d) => d.key === key)?.label || null;

// ---------------------------------------------------------------------------------------------
// Everything below turns the lists above into challenges the rest of the app understands.
// ---------------------------------------------------------------------------------------------

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad2 = (n) => String(n).padStart(2, "0");
const WALL_BALL_ID = /^hyrox-wallballs-([a-z0-9-]+)-(\d{4})-(\d{2})$/;

function displayDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export const isValidWallBallScore = (challenge, score) =>
  Number.isInteger(score) && score >= challenge.minScore && score <= challenge.maxScore;

function testFor(test, y, m) {
  const month = `${y}-${pad2(m)}`;
  if (month < WALL_BALLS_FIRST_MONTH) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const startDay = `${month}-01`;
  const endDay = `${month}-${pad2(last)}`;
  const span = test.seconds === 60 ? "1 minute" : `${test.seconds} seconds`;
  const goal = `Most wall balls in ${span}`;
  const saved = wallBallSettings();
  return {
    id: `hyrox-wallballs-${test.key}-${month}`,
    title: `${test.title} · ${MONTH_NAMES[m - 1]}`,
    summary: `As many wall balls as you can in ${span}, in the Open or Pro division, on video.`,
    description: `Pick your division, set a ${span} timer and do as many wall balls as you can to your division's target. Film the ball's weight label first, then the full set, then your one-time code, and submit your rep count.`,
    goal,
    category: "HYROX",
    kind: COMPETITIVE_KIND,
    wallBallTest: { test: test.key, seconds: test.seconds },
    formatGroup: formatGroupFor({
      base: "hyrox-wallballs",
      name: "Wall Balls",
      month,
      formatKey: test.key,
      label: secondsLabel(test.seconds),
      short: secondsShort(test.seconds),
      order: test.seconds,
    }),
    type: "competitive",
    period: "monthly",
    startDay,
    endDay,
    startDate: displayDay(startDay),
    endDate: displayDay(endDay),
    startLabel: displayDay(startDay).replace(/, \d{4}$/, ""),
    duration: "1 Month",
    unit: "reps",
    lowerIsBetter: false,
    minScore: 1,
    maxScore: test.maxReps,
    seconds: test.seconds,
    videoMaxSeconds: test.videoMaxSeconds,
    // Divisions picked when joining; each has its own leaderboard (and, by default, its own top 3).
    competitionDivisions: WALL_BALL_DIVISIONS,
    awardsByCompetitionDivision: WALL_BALL_PLACEMENT_POINTS !== "overall",
    divisionStandards: saved.divisions,
    weightLabelInVideo: true,
    // Where the admin's text is saved (the challenge page's editor uses these).
    settingsKey: "hyrox_wall_balls",
    settingsGroup: "wall-balls",
    movementStandard: saved.movementStandard,
    standard: [
      "Use your division's ball and target (below). Every rep: a full squat, then the ball hits the target at or above the line.",
      "Start the video on the ball's weight label, readable.",
      `Then the full set in one continuous take, with a ${span} timer; only reps finished before it ends count. Your whole body, the ball and the target stay in view.`,
      `End by showing your one-time code on screen (paper or another phone) or saying it out loud. At most ${test.videoMaxSeconds} seconds in all.`,
    ],
    prize: "Leaderboard feature",
    participants: 0,
    progress: 0,
    leaderboard: [],
    accent: "from-amber-500 to-amber-700",
    badgeTitle: `${test.title} — Completed`,
    badgeDetail: `HYROX · ${goal} · ${displayDay(startDay)} – ${displayDay(endDay)}`,
  };
}

// The test challenge for an id (any month), or null.
export function getWallBallChallenge(id) {
  const match = typeof id === "string" && id.match(WALL_BALL_ID);
  if (!match) return null;
  const [, key, y, m] = match;
  const test = WALL_BALL_TESTS.find((t) => t.key === key);
  const month = Number(m);
  if (!test || month < 1 || month > 12) return null;
  return testFor(test, Number(y), month);
}

export const isWallBallId = (id) => Boolean(getWallBallChallenge(id));

// This month's and next month's tests (Central), none before the first month.
export function currentWallBallChallenges(now = Date.now()) {
  const { y, m } = zonedDate(now);
  const next = m === 12 ? [y + 1, 1] : [y, m + 1];
  return [[y, m], next].flatMap(([yy, mm]) => WALL_BALL_TESTS.map((t) => testFor(t, yy, mm))).filter(Boolean);
}
