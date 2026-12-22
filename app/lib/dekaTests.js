// DEKA tests (Med Ball Sit-Up Throws, Dead Ball Over the Shoulder, Box Step/Jump Overs, RAM
// Alternating Reverse Lunges, RAM Burpees), all in one place. No "use client": the server (which enforces the rules) and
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
//   - movements with equipment (Dead Ball, RAM: weight; Box: height): the value for men and women,
//     entered in Admin > Challenges > Templates; the video starts on the ball's or RAM's weight
//     label, or the box height, and ends on the code.
//
// To add or remove a test, add or remove a line below. A test's `key` is part of the challenge id
// ("deka-situp-throws-15s-2027-01"): don't change it once members have joined.

import { COMPETITIVE_KIND } from "@/app/lib/strengthChallenges";
import { zonedDate } from "@/app/lib/challengeTimeZone";
import { formatGroupFor, secondsLabel, secondsShort } from "@/app/lib/challengeFormats";

// `movement` picks the settings (movement standard, ball weights) a test uses: DEKA_MOVEMENTS.
// `retired`: no longer runs (not listed, can't be joined); kept so its id still opens.
// Each movement is one challenge with a format per timer (app/lib/challengeFormats.js).
export const DEKA_TESTS = [
  { key: "situp-throws-15s", movement: "situp-throws", seconds: 15, videoMaxSeconds: 20, maxReps: 60, title: "DEKA Sit-Ups – 15 Seconds", retired: true },
  { key: "situp-throws-30s", movement: "situp-throws", seconds: 30, videoMaxSeconds: 35, maxReps: 100, title: "DEKA Sit-Ups – 30 Seconds" },
  { key: "situp-throws-1min", movement: "situp-throws", seconds: 60, videoMaxSeconds: 65, maxReps: 180, title: "DEKA Sit-Ups – 1 Minute" },
  // The video also shows the ball's weight label first and the code last, so it can run longer.
  { key: "deadball-30s", movement: "dead-ball", seconds: 30, videoMaxSeconds: 50, maxReps: 40, title: "Dead Ball Over the Shoulder – 30 Seconds" },
  { key: "deadball-1min", movement: "dead-ball", seconds: 60, videoMaxSeconds: 80, maxReps: 70, title: "Dead Ball Over the Shoulder – 1 Minute" },
  { key: "deadball-wall-30s", movement: "dead-ball-wall", seconds: 30, videoMaxSeconds: 50, maxReps: 40, title: "Dead Ball Over the Wall – 30 Seconds" },
  { key: "deadball-wall-1min", movement: "dead-ball-wall", seconds: 60, videoMaxSeconds: 80, maxReps: 70, title: "Dead Ball Over the Wall – 1 Minute" },
  { key: "box-30s", movement: "box-overs", seconds: 30, videoMaxSeconds: 50, maxReps: 40, title: "Box Step/Jump Overs – 30 Seconds" },
  { key: "box-1min", movement: "box-overs", seconds: 60, videoMaxSeconds: 80, maxReps: 70, title: "Box Step/Jump Overs – 1 Minute" },
  { key: "ram-lunges-30s", movement: "ram-lunges", seconds: 30, videoMaxSeconds: 50, maxReps: 50, title: "RAM Alternating Reverse Lunges – 30 Seconds" },
  { key: "ram-lunges-1min", movement: "ram-lunges", seconds: 60, videoMaxSeconds: 80, maxReps: 90, title: "RAM Alternating Reverse Lunges – 1 Minute" },
  { key: "ram-burpees-30s", movement: "ram-burpees", seconds: 30, videoMaxSeconds: 50, maxReps: 30, title: "RAM Burpees – 30 Seconds" },
  { key: "ram-burpees-1min", movement: "ram-burpees", seconds: 60, videoMaxSeconds: 80, maxReps: 50, title: "RAM Burpees – 1 Minute" },
];

// `equipment`: what the admin enters for men and women (Admin > Challenges > Templates) and the
// video shows at the start. "weight" saves weightMen / weightWomen, "height" heightMen /
// heightWomen. `item` names it in the rules ("the ball's weight label").
const EQUIPMENT = {
  ball: { measure: "weight", label: "Ball weight", item: "ball", inVideo: "the ball's weight label", example: ["40 kg", "20 kg"] },
  ram: { measure: "weight", label: "RAM weight", item: "RAM", inVideo: "the RAM's weight label", example: ["10 kg", "7.5 kg"] },
  box: { measure: "height", label: "Box height", item: "box", inVideo: "the box height (a tape measure against the box)", example: ["24 in", "20 in"] },
};

export const DEKA_MOVEMENTS = {
  "situp-throws": { name: "DEKA Sit-Ups", goalNoun: "med ball sit-up throws", equipment: null },
  "dead-ball": { name: "Dead Ball Over the Shoulder", goalNoun: "dead ball over the shoulder reps", equipment: EQUIPMENT.ball },
  "dead-ball-wall": { name: "Dead Ball Over the Wall", goalNoun: "dead ball over the wall reps", equipment: EQUIPMENT.ball },
  "box-overs": { name: "Box Step/Jump Overs", goalNoun: "box step-overs or jump-overs", equipment: EQUIPMENT.box },
  "ram-lunges": { name: "RAM Alternating Reverse Lunges", goalNoun: "RAM alternating reverse lunges", equipment: EQUIPMENT.ram },
  "ram-burpees": { name: "RAM Burpees", goalNoun: "RAM burpees", equipment: EQUIPMENT.ram },
};

// The first month each movement's tests run (YYYY-MM).
export const DEKA_TESTS_FIRST_MONTH = "2027-01";
export const DEKA_FIRST_MONTH_BY_MOVEMENT = {
  "situp-throws": DEKA_TESTS_FIRST_MONTH,
  "dead-ball": "2027-01",
  "dead-ball-wall": "2027-01",
  "box-overs": "2027-01",
  "ram-lunges": "2027-01",
  "ram-burpees": "2027-01",
};

// Box Step/Jump Overs: step-overs and jump-overs count and rank together. To split them, set this
// to the first month to split (YYYY-MM, e.g. "2027-06"): from then on members pick Step-overs or
// Jump-overs when they join, each has its own leaderboard, and the top 3 of each earn points.
// Months before it stay combined. null = never split.
export const DEKA_BOX_SPLIT_FROM = null;
export const BOX_STYLES = [
  { key: "step", label: "Step-overs" },
  { key: "jump", label: "Jump-overs" },
];

// Longest movement standard the admin can save.
export const MOVEMENT_STANDARD_MAX = 2000;
const WEIGHT_MAX = 40;

// The admin's edits (challenge_templates "deka_tests"), applied in place on the server and in the
// app like the other template edits: { movementStandard (the sit-up throws, from before there
// were other movements), movements: { "dead-ball": { movementStandard, weightMen, weightWomen } } }.
const settings = { movementStandard: "", movements: {} };

const cleanText = (v, max) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");

const EQUIPMENT_FIELDS = { weight: ["weightMen", "weightWomen"], height: ["heightMen", "heightWomen"] };
export const equipmentFields = (movement) => EQUIPMENT_FIELDS[DEKA_MOVEMENTS[movement]?.equipment?.measure] || [];
export const dekaEquipment = (movement) => DEKA_MOVEMENTS[movement]?.equipment || null;

function cleanMovement(raw, movement) {
  return {
    movementStandard: cleanText(raw?.movementStandard, MOVEMENT_STANDARD_MAX),
    ...Object.fromEntries(equipmentFields(movement).map((f) => [f, cleanText(raw?.[f], WEIGHT_MAX)])),
  };
}

export function cleanDekaSettings(raw) {
  const movements = {};
  for (const key of Object.keys(DEKA_MOVEMENTS)) {
    if (key === "situp-throws") continue;
    movements[key] = cleanMovement(raw?.movements?.[key], key);
  }
  return { movementStandard: cleanText(raw?.movementStandard, MOVEMENT_STANDARD_MAX), movements };
}

// `current` with one movement's fields changed (only the fields given).
export function mergeDekaSettings(current, movement, patch) {
  const base = cleanDekaSettings(current);
  if (!DEKA_MOVEMENTS[movement]) return base;
  const fields = Object.fromEntries(
    ["movementStandard", ...equipmentFields(movement)].filter((k) => typeof patch?.[k] === "string").map((k) => [k, patch[k]])
  );
  if (movement === "situp-throws") return cleanDekaSettings({ ...base, ...("movementStandard" in fields ? { movementStandard: fields.movementStandard } : {}) });
  return cleanDekaSettings({ ...base, movements: { ...base.movements, [movement]: { ...base.movements[movement], ...fields } } });
}

export function applyDekaOverrides(raw) {
  Object.assign(settings, cleanDekaSettings(raw));
}

export const dekaMovementSettings = (movement) =>
  movement === "situp-throws" ? { movementStandard: settings.movementStandard } : settings.movements[movement] || cleanMovement({}, movement);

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
  const eq = movement.equipment;
  const [menField, womenField] = equipmentFields(test.movement);
  const equipment = eq ? { label: eq.label, item: eq.item, measure: eq.measure, inVideo: eq.inVideo, men: saved[menField] || "", women: saved[womenField] || "" } : null;
  const split = test.movement === "box-overs" && DEKA_BOX_SPLIT_FROM && month >= DEKA_BOX_SPLIT_FROM;
  const item = eq?.item === "box" ? "the box" : `the ${eq?.item}`;
  return {
    id: `deka-${test.key}-${month}`,
    title: `${test.title} · ${MONTH_NAMES[m - 1]}`,
    summary: `As many ${movement.goalNoun} as you can in ${span}, on video.`,
    description: eq
      ? `Set a ${span} timer and do as many ${movement.goalNoun} as you can. Film ${eq.inVideo} first, then the full set, then your one-time code, and submit your rep count.`
      : `Set a ${test.seconds}-second timer and do as many ${movement.goalNoun} as you can. Film the full burst and submit your rep count.`,
    goal,
    category: "DEKA",
    kind: COMPETITIVE_KIND,
    dekaTest: { test: test.key, movement: test.movement, seconds: test.seconds },
    formatGroup: formatGroupFor({
      base: `deka-${test.movement}`,
      name: movement.name,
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
    // The set's own timer (shown in the rules), and the longest video allowed.
    seconds: test.seconds,
    videoMaxSeconds: test.videoMaxSeconds,
    // Where the admin's text and weights are saved (the challenge page's editor uses these).
    settingsKey: "deka_tests",
    settingsGroup: test.movement,
    movementStandard: saved.movementStandard || "",
    ...(equipment ? { equipment, weightLabelInVideo: true } : {}),
    // Box Step/Jump Overs split by style (DEKA_BOX_SPLIT_FROM): picked when joining, ranked apart.
    ...(split ? { competitionDivisions: BOX_STYLES, awardsByCompetitionDivision: true, divisionNoun: "style" } : {}),
    standard: eq
      ? [
          `${eq.label}: ${equipment.men || "coming soon"} (men) · ${equipment.women || "coming soon"} (women).`,
          `Start the video on ${eq.inVideo}, readable.`,
          `Then the full set in one continuous take, with a ${span} timer; only reps finished before it ends count. Your whole body and ${item} stay in view.`,
          ...(test.movement === "box-overs"
            ? [split ? "Step-overs and jump-overs rank separately: do the style you picked." : "Step-overs and jump-overs both count, and rank together."]
            : []),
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
  return [[y, m], next].flatMap(([yy, mm]) => DEKA_TESTS.filter((t) => !t.retired).map((t) => testFor(t, yy, mm))).filter(Boolean);
}
