// HYROX machine tests (Rower and SkiErg), all in one place. No "use client": the server (which
// enforces the rules) and the app share it. They sit in the HYROX category, so they stay behind its
// launch switch in app/lib/challengeCategories.js (trainers/admins can open them before launch).
//
// Every machine runs every test, every month (the 1st to the last day, Central), created
// automatically like the competitive Strength challenges: this month's and next month's show.
// Each test is its own challenge ("Row 2,000m – January"), so the one-per-test-per-month rule is
// built in, and members can take as many different tests in a month as they like.
//
// They work like the other competitive challenges (they use the same kind, so points, pending
// points, top-3 video review at /admin/strength, disputes and invalid results are the same), plus:
//   - a typed result: meters for a max-distance test, a time (m:ss.t) for a for-time test
//   - a photo of the final monitor screen AND a video (VIDEO_MIN_SECONDS–VIDEO_MAX_SECONDS)
//   - the one-time code every submission has (app/lib/challengeProof.js): here it has to be in the
//     video AND in the monitor photo
//   - the duplicate photo/video check every submission has (flagged for review, never rejected)
//   - leaderboards with Overall, Men / Women and age-group views like every challenge
//     (app/lib/leaderboardDivisions.js); placement points go to the top 3 overall
//
// To add or remove a test or a machine, add or remove a line below. A test's `key` and a machine's
// `key` make up the challenge id ("hyrox-row-2000m-2027-01"): don't change a key once members have
// joined it (their results are stored under the id).

import { COMPETITIVE_KIND } from "@/app/lib/strengthChallenges";
import { zonedDate } from "@/app/lib/challengeTimeZone";
import { formatGroupFor, metersLabel, secondsLabel, secondsShort } from "@/app/lib/challengeFormats";

export const HYROX_MACHINES = [
  { key: "row", name: "Row", machine: "Rower" },
  { key: "ski", name: "SkiErg", machine: "SkiErg" },
];

// type "max-distance": most meters in `seconds` (higher is better).
// type "for-time":     fastest time over `meters` (lower is better), entered as m:ss.t.
export const HYROX_TESTS = [
  { key: "30s-max", type: "max-distance", seconds: 30, title: "30-Second Max" },
  { key: "1min-max", type: "max-distance", seconds: 60, title: "1-Minute Max" },
  { key: "500m", type: "for-time", meters: 500, title: "500m" },
  { key: "1000m", type: "for-time", meters: 1000, title: "1,000m" },
  { key: "2000m", type: "for-time", meters: 2000, title: "2,000m" },
  { key: "5000m", type: "for-time", meters: 5000, title: "5,000m" },
];

// The first month they run (YYYY-MM).
export const HYROX_TESTS_FIRST_MONTH = "2027-01";

// Proof rules.
export const VIDEO_MIN_SECONDS = 15;
export const VIDEO_MAX_SECONDS = 30;

// Setup tips, shown before the submit form.
export const SETUP_TIPS = [
  "Set the monitor to the test before you start: the time (30 seconds or 1 minute) for a max-distance test, or the distance for a for-time test.",
  "Film from the side, close enough that the monitor is readable.",
  "Tap \"Submit result\" first to get your code. Show it on screen (paper or another phone) or say it in the video, and keep it next to the monitor in the photo.",
  `The video is ${VIDEO_MIN_SECONDS}–${VIDEO_MAX_SECONDS} seconds and shows the end of the effort, with you and the monitor both in view.`,
  "Take a photo of the final monitor screen, with your code next to it, as soon as you finish.",
];

// ---------------------------------------------------------------------------------------------
// Everything below turns the lists above into challenges the rest of the app understands.
// ---------------------------------------------------------------------------------------------

export const isHyroxTest = (c) => Boolean(c?.hyroxTest);

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad2 = (n) => String(n).padStart(2, "0");
const HYROX_ID = /^hyrox-([a-z0-9]+)-([a-z0-9-]+)-(\d{4})-(\d{2})$/;

function displayDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// 452.3 -> "7:32.3"; 3723.4 -> "1:02:03.4".
export function formatTenths(seconds) {
  const tenths = Math.max(0, Math.round(Number(seconds) * 10));
  const h = Math.floor(tenths / 36000);
  const m = Math.floor((tenths % 36000) / 600);
  const s = Math.floor((tenths % 600) / 10);
  const t = tenths % 10;
  const sec = `${pad2(s)}.${t}`;
  return h ? `${h}:${pad2(m)}:${sec}` : `${m}:${sec}`;
}

// "7:32.3", "7:32", "1:02:03.4" -> seconds (tenths at most), or null.
export function parseTenths(text) {
  const m = String(text || "").trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d))?$/);
  if (!m) return null;
  const [, h, mi, s, t] = m;
  if (Number(s) >= 60 || (h && Number(mi) >= 60)) return null;
  const total = (Number(h) || 0) * 3600 + Number(mi) * 60 + Number(s) + (Number(t) || 0) / 10;
  return Math.round(total * 10) / 10;
}

// What a valid result is: meters (whole numbers) for max-distance, seconds (tenths) for time.
// The limits are generous, only there to catch typos.
function scoreLimits(test) {
  if (test.type === "max-distance") return { minScore: 1, maxScore: test.seconds * 10 };
  return { minScore: Math.round((test.meters / 500) * 50), maxScore: Math.round((test.meters / 500) * 600) };
}

export function isValidHyroxScore(challenge, score) {
  if (!Number.isFinite(score)) return false;
  if (score < challenge.minScore || score > challenge.maxScore) return false;
  return challenge.lowerIsBetter ? Math.abs(score * 10 - Math.round(score * 10)) < 1e-6 : Number.isInteger(score);
}

function testFor(machine, test, y, m) {
  const month = `${y}-${pad2(m)}`;
  if (month < HYROX_TESTS_FIRST_MONTH) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const startDay = `${month}-01`;
  const endDay = `${month}-${pad2(last)}`;
  const forTime = test.type === "for-time";
  const goal = forTime ? `Fastest ${test.title} on the ${machine.machine}` : `Most meters in ${test.seconds === 60 ? "1 minute" : `${test.seconds} seconds`} on the ${machine.machine}`;
  return {
    id: `hyrox-${machine.key}-${test.key}-${month}`,
    title: `${machine.name} ${test.title} – ${MONTH_NAMES[m - 1]}`,
    summary: forTime
      ? `${test.title} on the ${machine.machine} for time. Fastest time wins.`
      : `As many meters as you can in ${test.seconds === 60 ? "1 minute" : `${test.seconds} seconds`} on the ${machine.machine}.`,
    description: forTime
      ? `Set the ${machine.machine} monitor to ${test.title}, go as fast as you can, and submit your time (m:ss.t) with a photo of the final screen and a short video.`
      : `Set the ${machine.machine} monitor to ${test.seconds === 60 ? "1:00" : `0:${test.seconds}`}, go all out, and submit your meters with a photo of the final screen and a short video.`,
    goal,
    category: "HYROX",
    kind: COMPETITIVE_KIND,
    hyroxTest: { machine: machine.key, machineName: machine.machine, test: test.key, type: test.type, meters: test.meters ?? null, seconds: test.seconds ?? null },
    monitorTest: true,
    // One challenge per machine with a format per test: the timed maxes first, then the distances.
    formatGroup: formatGroupFor({
      base: `hyrox-${machine.key}`,
      name: `HYROX ${machine.name}`,
      month,
      formatKey: test.key,
      label: forTime ? `${metersLabel(test.meters)} for time` : `Max meters in ${secondsLabel(test.seconds)}`,
      short: forTime ? metersLabel(test.meters) : secondsShort(test.seconds),
      order: forTime ? 1000 + test.meters : test.seconds,
    }),
    type: "competitive",
    period: "monthly",
    startDay,
    endDay,
    startDate: displayDay(startDay),
    endDate: displayDay(endDay),
    startLabel: displayDay(startDay).replace(/, \d{4}$/, ""),
    duration: "1 Month",
    unit: forTime ? "time" : "meters",
    scoreFormat: forTime ? "time-tenths" : "meters",
    lowerIsBetter: forTime,
    ...scoreLimits(test),
    // Max-distance tests: the monitor's own timer (no separate one needed).
    seconds: null,
    videoMinSeconds: VIDEO_MIN_SECONDS,
    videoMaxSeconds: VIDEO_MAX_SECONDS,
    photoRequired: true,
    standard: [
      forTime
        ? `The monitor is set to ${test.title} before you start; your time is the one it shows at the finish.`
        : `The monitor is set to ${test.seconds === 60 ? "1:00" : `0:${test.seconds}`} before you start; your result is the meters it shows when time runs out.`,
      "The photo shows the final monitor screen, readable.",
      `The video is ${VIDEO_MIN_SECONDS}–${VIDEO_MAX_SECONDS} seconds, one take, showing the end of the effort with you and the monitor both in view.`,
      "Your one-time code is visible in the photo and visible or said out loud in the video.",
    ],
    prize: "Leaderboard feature",
    participants: 0,
    progress: 0,
    leaderboard: [],
    accent: "from-amber-500 to-amber-700",
    badgeTitle: `${machine.name} ${test.title} — Completed`,
    badgeDetail: `HYROX · ${goal} · ${displayDay(startDay)} – ${displayDay(endDay)}`,
  };
}

// The test challenge for an id (any month), or null.
export function getHyroxTestChallenge(id) {
  const match = typeof id === "string" && id.match(HYROX_ID);
  if (!match) return null;
  const [, machineKey, testKey, y, m] = match;
  const machine = HYROX_MACHINES.find((x) => x.key === machineKey);
  const test = HYROX_TESTS.find((x) => x.key === testKey);
  const month = Number(m);
  if (!machine || !test || month < 1 || month > 12) return null;
  return testFor(machine, test, Number(y), month);
}

export const isHyroxTestId = (id) => Boolean(getHyroxTestChallenge(id));

// This month's and next month's tests (Central), none before the first month.
export function currentHyroxTestChallenges(now = Date.now()) {
  const { y, m } = zonedDate(now);
  const next = m === 12 ? [y + 1, 1] : [y, m + 1];
  return [[y, m], next]
    .flatMap(([yy, mm]) => HYROX_MACHINES.flatMap((machine) => HYROX_TESTS.map((test) => testFor(machine, test, yy, mm))))
    .filter(Boolean);
}
