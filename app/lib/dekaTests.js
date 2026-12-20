// DEKA sit-up tests, all in one place. No "use client": the server (which enforces the rules) and
// the app share it. They sit in the DEKA category, so they stay behind its launch switch in
// app/lib/challengeCategories.js (trainers/admins can open them before launch).
//
// Every test runs every month (the 1st to the last day, Central), created automatically like the
// competitive Strength and HYROX challenges: this month's and next month's show. Each test is its
// own challenge ("DEKA Med Ball Sit-Up Throws – 15 Seconds · January"), so a new submission
// replaces the previous one, and members can take both tests in a month.
//
// They work like the other competitive challenges (same kind: points, pending points, placement
// points for the top 3 overall, top-3 video review at /admin/strength, disputes, the one-time
// code and the duplicate check), with:
//   - a typed rep count (most reps wins)
//   - a video of the full burst, at most `videoMaxSeconds` long, with the one-time code shown or
//     said in it
//   - the movement standard: text the admin writes on the challenge page, saved in the database
//     (challenge_templates, key "deka_tests"; supabase/migrations/20270103000000_deka_video_retention.sql)
//     and shown to members before they record
//
// To add or remove a test, add or remove a line below. A test's `key` is part of the challenge id
// ("deka-situp-throws-15s-2027-01"): don't change it once members have joined.

import { COMPETITIVE_KIND } from "@/app/lib/strengthChallenges";
import { zonedDate } from "@/app/lib/challengeTimeZone";

export const DEKA_TESTS = [
  { key: "situp-throws-15s", seconds: 15, videoMaxSeconds: 20, maxReps: 60, title: "DEKA Med Ball Sit-Up Throws – 15 Seconds" },
  { key: "situp-throws-30s", seconds: 30, videoMaxSeconds: 35, maxReps: 100, title: "DEKA Med Ball Sit-Up Throws – 30 Seconds" },
];

// The first month they run (YYYY-MM).
export const DEKA_TESTS_FIRST_MONTH = "2027-01";

// Longest movement standard the admin can save.
export const MOVEMENT_STANDARD_MAX = 2000;

// The admin's edits (challenge_templates "deka_tests"), applied in place on the server and in the
// app like the other template edits.
const settings = { movementStandard: "" };

export function cleanDekaSettings(raw) {
  const text = typeof raw?.movementStandard === "string" ? raw.movementStandard.replace(/\r\n/g, "\n").trim() : "";
  return { movementStandard: text.slice(0, MOVEMENT_STANDARD_MAX) };
}

export function applyDekaOverrides(raw) {
  Object.assign(settings, cleanDekaSettings(raw));
}

export const dekaMovementStandard = () => settings.movementStandard;

// ---------------------------------------------------------------------------------------------
// Everything below turns the list above into challenges the rest of the app understands.
// ---------------------------------------------------------------------------------------------

export const isDekaTest = (c) => Boolean(c?.dekaTest);

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad2 = (n) => String(n).padStart(2, "0");
const DEKA_ID = /^deka-([a-z0-9-]+)-(\d{4})-(\d{2})$/;

function displayDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export const isValidDekaScore = (challenge, score) =>
  Number.isInteger(score) && score >= challenge.minScore && score <= challenge.maxScore;

function testFor(test, y, m) {
  const month = `${y}-${pad2(m)}`;
  if (month < DEKA_TESTS_FIRST_MONTH) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const startDay = `${month}-01`;
  const endDay = `${month}-${pad2(last)}`;
  const goal = `Most med ball sit-up throws in ${test.seconds} seconds`;
  return {
    id: `deka-${test.key}-${month}`,
    title: `${test.title} · ${MONTH_NAMES[m - 1]}`,
    summary: `As many med ball sit-up throws as you can in ${test.seconds} seconds, on video.`,
    description: `Set a ${test.seconds}-second timer and do as many med ball sit-up throws as you can. Film the full burst and submit your rep count.`,
    goal,
    category: "DEKA",
    kind: COMPETITIVE_KIND,
    dekaTest: { test: test.key, seconds: test.seconds },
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
    // The burst's own timer (shown in the rules), and the longest video allowed.
    seconds: test.seconds,
    videoMaxSeconds: test.videoMaxSeconds,
    movementStandard: settings.movementStandard,
    standard: [
      `Set a ${test.seconds}-second timer; only reps finished before it ends count.`,
      `One continuous take of the full burst, at most ${test.videoMaxSeconds} seconds, with your whole body and the ball in view.`,
      "Your one-time code is shown on screen (paper or another phone) or said out loud in the video.",
    ],
    prize: "Leaderboard feature",
    participants: 0,
    progress: 0,
    leaderboard: [],
    accent: "from-sky-600 to-sky-800",
    badgeTitle: `${test.title} — Completed`,
    badgeDetail: `DEKA · ${goal} · ${displayDay(startDay)} – ${displayDay(endDay)}`,
  };
}

// The test challenge for an id (any month), or null.
export function getDekaTestChallenge(id) {
  const match = typeof id === "string" && id.match(DEKA_ID);
  if (!match) return null;
  const [, key, y, m] = match;
  const test = DEKA_TESTS.find((t) => t.key === key);
  const month = Number(m);
  if (!test || month < 1 || month > 12) return null;
  return testFor(test, Number(y), month);
}

export const isDekaTestId = (id) => Boolean(getDekaTestChallenge(id));

// This month's and next month's tests (Central), none before the first month.
export function currentDekaTestChallenges(now = Date.now()) {
  const { y, m } = zonedDate(now);
  const next = m === 12 ? [y + 1, 1] : [y, m + 1];
  return [[y, m], next].flatMap(([yy, mm]) => DEKA_TESTS.map((t) => testFor(t, yy, mm))).filter(Boolean);
}
