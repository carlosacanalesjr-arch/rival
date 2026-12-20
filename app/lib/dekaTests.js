// DEKA tests (Med Ball Sit-Up Throws, Dead Ball Over the Shoulder), all in one place. No "use client": the server (which enforces the rules) and
// the app share it. They sit in the DEKA category, so they stay behind its launch switch in
// app/lib/challengeCategories.js (trainers/admins can open them before launch).
//
// Every test runs every month (the 1st to the last day, Central), created automatically like the
// competitive Strength and HYROX challenges: this month's and next month's show. Each test is its
// own challenge ("DEKA Med Ball Sit-Up Throws – 15 Seconds · January"), so members can take every
// test in a month, with any number of attempts each (app/lib/challengeAttempts.js).
//
// They work like the other competitive challenges (same kind: points, pending points, placement
// points for the top 3 overall, top-3 video review at /admin/strength, disputes, the one-time
// code and the duplicate check), with:
//   - a typed rep count (most reps wins)
//   - a video of the full burst, at most `videoMaxSeconds` long, with the one-time code shown or
//     said in it
//   - the movement standard: text the admin writes on the challenge page (or Admin > Challenges >
//     Templates), saved in the database (challenge_templates, key "deka_tests";
//     supabase/migrations/20270103000000_deka_video_retention.sql) and shown to members before
//     they record. One per movement.
//   - weighted movements (Dead Ball): the ball's weight for men and women, entered in Admin >
//     Challenges > Templates; the video starts on the ball's weight label and ends on the code.
//
// To add or remove a test, add or remove a line below. A test's `key` is part of the challenge id
// ("deka-situp-throws-15s-2027-01"): don't change it once members have joined.

import { COMPETITIVE_KIND } from "@/app/lib/strengthChallenges";
import { zonedDate } from "@/app/lib/challengeTimeZone";

// `movement` picks the settings (movement standard, ball weights) a test uses: DEKA_MOVEMENTS.
export const DEKA_TESTS = [
  { key: "situp-throws-15s", movement: "situp-throws", seconds: 15, videoMaxSeconds: 20, maxReps: 60, title: "DEKA Med Ball Sit-Up Throws – 15 Seconds" },
  { key: "situp-throws-30s", movement: "situp-throws", seconds: 30, videoMaxSeconds: 35, maxReps: 100, title: "DEKA Med Ball Sit-Up Throws – 30 Seconds" },
  // The video also shows the ball's weight label first and the code last, so it can run longer.
  { key: "deadball-30s", movement: "dead-ball", seconds: 30, videoMaxSeconds: 50, maxReps: 40, title: "Dead Ball Over the Shoulder – 30 Seconds" },
  { key: "deadball-1min", movement: "dead-ball", seconds: 60, videoMaxSeconds: 80, maxReps: 70, title: "Dead Ball Over the Shoulder – 1 Minute" },
];

// `weighted`: the admin enters the ball's weight for men and women (Admin > Challenges >
// Templates), and the video starts on the ball's weight label.
export const DEKA_MOVEMENTS = {
  "situp-throws": { name: "Med Ball Sit-Up Throws", goalNoun: "med ball sit-up throws", weighted: false },
  "dead-ball": { name: "Dead Ball Over the Shoulder", goalNoun: "dead ball over the shoulder reps", weighted: true },
};

// The first month each movement's tests run (YYYY-MM).
export const DEKA_TESTS_FIRST_MONTH = "2027-01";
export const DEKA_FIRST_MONTH_BY_MOVEMENT = { "situp-throws": DEKA_TESTS_FIRST_MONTH, "dead-ball": "2027-01" };

// Longest movement standard the admin can save.
export const MOVEMENT_STANDARD_MAX = 2000;
const WEIGHT_MAX = 40;

// The admin's edits (challenge_templates "deka_tests"), applied in place on the server and in the
// app like the other template edits: { movementStandard (the sit-up throws, from before there
// were other movements), movements: { "dead-ball": { movementStandard, weightMen, weightWomen } } }.
const settings = { movementStandard: "", movements: {} };

const cleanText = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");

function cleanMovement(raw, weighted) {
  return {
    movementStandard: cleanText(raw?.movementStandard, MOVEMENT_STANDARD_MAX),
    ...(weighted ? { weightMen: cleanText(raw?.weightMen, WEIGHT_MAX), weightWomen: cleanText(raw?.weightWomen, WEIGHT_MAX) } : {}),
  };
}

export function cleanDekaSettings(raw) {
  const movements = {};
  for (const [key, m] of Object.entries(DEKA_MOVEMENTS)) {
    if (key === "situp-throws") continue;
    movements[key] = cleanMovement(raw?.movements?.[key], m.weighted);
  }
  return { movementStandard: cleanText(raw?.movementStandard, MOVEMENT_STANDARD_MAX), movements };
}

// `current` with one movement's fields changed (only the fields given).
export function mergeDekaSettings(current, movement, patch) {
  const base = cleanDekaSettings(current);
  if (!DEKA_MOVEMENTS[movement]) return base;
  const fields = Object.fromEntries(
    ["movementStandard", "weightMen", "weightWomen"].filter((k) => typeof patch?.[k] === "string").map((k) => [k, patch[k]])
  );
  if (movement === "situp-throws") return cleanDekaSettings({ ...base, ...("movementStandard" in fields ? { movementStandard: fields.movementStandard } : {}) });
  return cleanDekaSettings({ ...base, movements: { ...base.movements, [movement]: { ...base.movements[movement], ...fields } } });
}

export function applyDekaOverrides(raw) {
  Object.assign(settings, cleanDekaSettings(raw));
}

export const dekaMovementSettings = (movement) =>
  movement === "situp-throws" ? { movementStandard: settings.movementStandard } : settings.movements[movement] || cleanMovement({}, true);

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
  if (month < (DEKA_FIRST_MONTH_BY_MOVEMENT[test.movement] || DEKA_TESTS_FIRST_MONTH)) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const startDay = `${month}-01`;
  const endDay = `${month}-${pad2(last)}`;
  const movement = DEKA_MOVEMENTS[test.movement];
  const saved = dekaMovementSettings(test.movement);
  const span = test.seconds === 60 ? "1 minute" : `${test.seconds} seconds`;
  const goal = `Most ${movement.goalNoun} in ${span}`;
  const weights = movement.weighted ? { men: saved.weightMen || "", women: saved.weightWomen || "" } : null;
  return {
    id: `deka-${test.key}-${month}`,
    title: `${test.title} · ${MONTH_NAMES[m - 1]}`,
    summary: `As many ${movement.goalNoun} as you can in ${span}, on video.`,
    description: movement.weighted
      ? `Set a ${span} timer and do as many ${movement.goalNoun} as you can. Film the ball's weight label first, then the full set, then your one-time code, and submit your rep count.`
      : `Set a ${test.seconds}-second timer and do as many ${movement.goalNoun} as you can. Film the full burst and submit your rep count.`,
    goal,
    category: "DEKA",
    kind: COMPETITIVE_KIND,
    dekaTest: { test: test.key, movement: test.movement, seconds: test.seconds },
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
    // The set's own timer (shown in the rules), and the longest video allowed.
    seconds: test.seconds,
    videoMaxSeconds: test.videoMaxSeconds,
    // Where the admin's text and weights are saved (the challenge page's editor uses these).
    settingsKey: "deka_tests",
    settingsGroup: test.movement,
    movementStandard: saved.movementStandard || "",
    ...(weights ? { ballWeights: weights, weightLabelInVideo: true } : {}),
    standard: movement.weighted
      ? [
          `Ball: ${weights.men || "weight coming soon"} (men) · ${weights.women || "weight coming soon"} (women).`,
          "Start the video on the ball's weight label, readable.",
          `Then the full set in one continuous take, with a ${span} timer; only reps finished before it ends count. Your whole body and the ball stay in view.`,
          `End by showing your one-time code on screen (paper or another phone) or saying it out loud. At most ${test.videoMaxSeconds} seconds in all.`,
        ]
      : [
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
