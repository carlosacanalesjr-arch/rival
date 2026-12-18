import { zonedDate, zonedMidnight } from "@/app/lib/challengeTimeZone";
import { registeredSport } from "@/app/lib/challengeRegistry";

// Goal challenges ("mileage-style"): Running, HYROX Row and SkiErg, and DEKA Bike. Settings and
// the code that builds each week's and month's challenges. No "use client", so the server (which
// enforces every rule) and the app share it.
//
// There are no levels. Every week and every month a fresh set of challenges opens per sport, one
// per goal below. Members join, log each session (the amount + a photo of their watch/app or the
// machine's monitor), and their sessions add up toward the goal. Hitting the goal earns a
// completion badge; the leaderboard ranks by the total. Points, pending points and disputes are
// the same as every other challenge (app/lib/server/challengeStore.js, challengeDisputes.js).
//
// Challenges aren't stored anywhere: each is built from its id (e.g. row-week-20000-2026-12-07),
// so a new week's and month's set exists automatically as soon as it's open to join.

// ---------------------------------------------------------------------------------------------
// SPORTS AND GOALS: edit these to change the challenges. Each number in weekly/monthly is one
// challenge, in the sport's unit.
// ---------------------------------------------------------------------------------------------
// Change goals between periods if you can: a goal removed mid-week (or mid-month) stops showing
// right away, and its leaderboard and end-of-period bonuses for that period go with it.
//   category      the Challenges category it shows under (and its launch switch,
//                 app/lib/challengeCategories.js)
//   unit          "mi" (miles, hundredths allowed), "m" (whole meters) or "cal" (whole calories)
//   reviewOver    a single log over this still counts, but goes to the admin review queue
//                 (/admin/flags)
//   maxPerLog     a single log over this is refused (stops typos)
export const GOAL_SPORTS = {
  run: {
    category: "Running",
    name: "Run",
    unit: "mi",
    weekly: [20, 30, 40, 50],
    monthly: [80, 120, 160, 200],
    reviewOver: 50,
    maxPerLog: 200,
  },
  row: {
    category: "HYROX",
    name: "Row",
    unit: "m",
    weekly: [10_000, 20_000, 30_000, 40_000],
    monthly: [40_000, 80_000, 120_000, 160_000],
    reviewOver: 30_000,
    maxPerLog: 100_000,
  },
  ski: {
    category: "HYROX",
    name: "SkiErg",
    unit: "m",
    weekly: [10_000, 15_000, 20_000, 30_000],
    monthly: [40_000, 60_000, 80_000, 120_000],
    reviewOver: 30_000,
    maxPerLog: 100_000,
  },
  bike: {
    category: "DEKA",
    name: "Bike",
    unit: "cal",
    weekly: [250, 500, 750, 1_000],
    monthly: [1_000, 2_000, 3_000, 4_000],
    reviewOver: 1_500,
    maxPerLog: 5_000,
  },
};

// Every week runs Monday 12:00 AM to Sunday 11:59 PM, and every month the 1st 12:00 AM to the last
// day 11:59 PM, in CHALLENGE_TIME_ZONE (app/lib/challengeTimeZone.js: Central). The window is the
// same for everyone, whenever they join.

// JOINING: a week's/month's challenges can be joined any time before they start, and joining
// closes the moment they start (Monday 12:00 AM / the 1st 12:00 AM). Once a period starts, Join
// signs members up for the next one (it opens as soon as the current one starts).

// JOIN REMINDER: how many days before a week/month starts members who haven't joined any of its
// challenges get an in-app reminder (3 = Friday for weekly, 3 days before the 1st for monthly).
// One per sport, and only for categories that have launched.
export const JOIN_REMINDER_DAYS_BEFORE_START = 3;

// Members can log as many sessions a day as they like: each is its own entry with its own amount
// and photo. At most this many per challenge.
export const MAX_RUNS_PER_CHALLENGE = 200;

// ONE LOG, EVERY CHALLENGE: a logged session counts toward every open challenge of the same sport
// the member has joined whose window includes the session's day (e.g. this week's and this month's
// Row). Deleting it takes it off all of them.

// ONE TIER PER ACTIVITY PER PERIOD: a member can be in only one weekly challenge and one monthly
// challenge of each sport for the same week / month (e.g. one of the weekly 20/30/40/50-mile Runs).
// Different sports go together freely (weekly Run + weekly Row + weekly Bike). Before it starts,
// they can switch to another tier (pending points move over); once it starts, no switching.
// Enforced by the server when joining (app/api/challenges/[id]/participation).

// The defaults above, kept so Admin > Challenges > Templates can show and reset to them.
export const DEFAULT_GOAL_SPORTS = JSON.parse(JSON.stringify(GOAL_SPORTS));

// Admin > Challenges > Templates saves changes to the sports above (names, units, tiers, limits) in
// the database (challenge_templates). They're applied here, in place, on the server and in the app.
// A tier taken out is kept in `retiredWeekly` / `retiredMonthly`, so weeks and months members
// already joined keep working; it just isn't offered for new periods.
export const GOAL_SPORT_FIELDS = ["category", "name", "unit", "weekly", "monthly", "reviewOver", "maxPerLog"];
const GOAL_UNITS = ["mi", "m", "cal", "reps"];
const tierList = (v) =>
  Array.isArray(v)
    ? [...new Set(v.map(Number).filter((x) => Number.isFinite(x) && x > 0 && x < 10_000_000).map((x) => Math.round(x)))].sort((a, b) => a - b).slice(0, 8)
    : null;

export function cleanGoalSportOverride(key, raw) {
  const base = DEFAULT_GOAL_SPORTS[key];
  if (!base || !raw || typeof raw !== "object") return null;
  const out = {};
  if (typeof raw.name === "string" && raw.name.trim()) out.name = raw.name.trim().slice(0, 30);
  if (typeof raw.category === "string" && raw.category.trim()) out.category = raw.category.trim().slice(0, 40);
  if (GOAL_UNITS.includes(raw.unit)) out.unit = raw.unit;
  for (const f of ["weekly", "monthly"]) {
    const list = tierList(raw[f]);
    if (list && list.length) out[f] = list;
  }
  for (const f of ["retiredWeekly", "retiredMonthly"]) {
    const list = tierList(raw[f]);
    if (list && list.length) out[f] = list;
  }
  for (const f of ["reviewOver", "maxPerLog"]) {
    const v = Number(raw[f]);
    if (Number.isFinite(v) && v > 0) out[f] = Math.min(10_000_000, v);
  }
  return out;
}

// Replaces every sport's settings with its defaults plus `overrides` ({ run: {...}, ... }).
export function applyGoalSportOverrides(overrides = {}) {
  for (const key of Object.keys(DEFAULT_GOAL_SPORTS)) {
    const clean = cleanGoalSportOverride(key, overrides?.[key]) || {};
    const target = GOAL_SPORTS[key];
    for (const f of Object.keys(target)) delete target[f];
    Object.assign(target, JSON.parse(JSON.stringify(DEFAULT_GOAL_SPORTS[key])), clean);
  }
}

// Running's numbers under their original names.
export const WEEKLY_GOAL_MILES = GOAL_SPORTS.run.weekly;
export const MONTHLY_GOAL_MILES = GOAL_SPORTS.run.monthly;
export const REVIEW_MILES_PER_RUN = GOAL_SPORTS.run.reviewOver;
export const MAX_MILES_PER_RUN = GOAL_SPORTS.run.maxPerLog;

// ---------------------------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const pad = (n) => String(n).padStart(2, "0");

// Plain calendar arithmetic on (y, m, d), independent of any time zone.
function addDays({ y, m, d }, days) {
  const t = new Date(Date.UTC(y, m - 1, d) + days * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const display = ({ y, m, d }) => `${SHORT_MONTHS[m - 1]} ${d}, ${y}`;
const shortDay = ({ m, d }) => `${SHORT_MONTHS[m - 1]} ${d}`;
const isoDay = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;
const midnight = (day) => zonedMidnight(day.y, day.m, day.d);
const lastDayOfMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// The Monday starting the week that `day` falls in.
function weekStart(day) {
  const weekday = new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

// --- units and wording --------------------------------------------------------------------

const METERS_PER_MILE = 1609.344;
const n = (x, digits = 0) => x.toLocaleString("en-US", { maximumFractionDigits: digits });

// The sport for a goal challenge (or a sport key), with its key.
// Custom goal challenges (Admin > Challenges) have their own "sport" ("cc:<id>") in the registry.
export function goalSport(challengeOrKey) {
  const key = typeof challengeOrKey === "string" ? challengeOrKey : challengeOrKey?.sport || "run";
  const sport = GOAL_SPORTS[key] || registeredSport(key);
  return sport ? { key, ...sport } : null;
}

const UNIT_WORDS = { mi: "miles", m: "meters", cal: "calories", reps: "reps" };

// Amounts rounded the way the sport logs them: miles to hundredths (0.1 + 0.2 shows as 0.3),
// meters and calories to whole numbers.
export const roundAmount = (sportKey, x) => (goalSport(sportKey)?.unit === "mi" ? Math.round(x * 100) / 100 : Math.round(x));
export const unitWord = (unit) => UNIT_WORDS[unit] || unit;
export const roundMiles = (x) => Math.round(x * 100) / 100;

// "≈ 12.4 mi · 20 km" for meters.
export const approxDistance = (meters) => `≈ ${n(meters / METERS_PER_MILE, 1)} mi · ${n(meters / 1000, 1)} km`;

// "24.5 mi", "20,000 m", "750 cal".
export function formatAmount(sportKey, x) {
  const unit = goalSport(sportKey)?.unit || "mi";
  return `${n(roundAmount(sportKey, x || 0), unit === "mi" ? 2 : 0)} ${unit}`;
}

// "24.5 / 30 mi", "12,000 / 20,000 m"
export function formatGoalProgress(sportKey, total, goal) {
  const unit = goalSport(sportKey)?.unit || "mi";
  return `${n(roundAmount(sportKey, total || 0), unit === "mi" ? 2 : 0)} / ${n(goal)} ${unit}`;
}
// Running's original name for it.
export const formatMilesProgress = (total, goal) => formatGoalProgress("run", total, goal);

// The words the app uses for each sport's sessions.
export function goalWords(sportKey) {
  const sport = goalSport(sportKey);
  // Custom goal challenges carry their own words (customChallenges.js).
  if (sport?.words) return sport.words;
  const run = sport.key === "run";
  const machine = { row: "rower", ski: "SkiErg", bike: "air bike" }[sport.key] || "machine";
  const amountWord = UNIT_WORDS[sport.unit] || sport.unit;
  return {
    noun: run ? "run" : "session", // "Delete this run" / "Delete this session"
    Noun: run ? "Run" : "Session",
    logLabel: run ? "Log a Run" : "Log a Session",
    amountWord,
    amountLabel: run ? "Miles for this run" : `${amountWord[0].toUpperCase()}${amountWord.slice(1)} for this session`,
    placeholder: sport.unit === "mi" ? "e.g. 5.2" : sport.unit === "m" ? "e.g. 5000" : "e.g. 120",
    proof: run
      ? "A screenshot of your watch or running app showing this run's distance."
      : `A photo of the ${machine}'s monitor showing this session's ${amountWord}.`,
    howTo: run
      ? [
          "After each run, take a screenshot of your watch or running app showing the distance.",
          "Tap Log a Run, enter the miles and the day you ran, and attach the screenshot. Ran twice in a day? Log each run on its own.",
          "Each run counts toward every running challenge you've joined, so this week's and this month's both go up.",
        ]
      : [
          `After each session, take a photo of the ${machine}'s monitor showing the ${amountWord}.`,
          `Tap Log a Session, enter the ${amountWord} and the day, and attach the photo. Two sessions in a day? Log each one on its own.`,
          `Each session counts toward every ${sport.name} challenge you've joined, so this week's and this month's both go up.`,
        ],
  };
}

// "20-Mile", "20K", "2,000-Cal"
function goalTitlePart(sportKey, amount) {
  const unit = goalSport(sportKey).unit;
  if (unit === "mi") return `${n(amount)}-Mile`;
  if (unit === "m") return `${n(amount / 1000, 1)}K`;
  if (unit === "reps") return `${n(amount)}-Rep`;
  return `${n(amount)}-Cal`;
}

// "20 miles", "20,000 meters (≈ 12.4 mi · 20 km)", "2,000 calories"
function goalText(sportKey, amount) {
  const unit = goalSport(sportKey).unit;
  if (unit === "mi") return `${n(amount)} miles`;
  if (unit === "m") return `${n(amount)} meters (${approxDistance(amount)})`;
  if (unit === "reps") return `${n(amount)} reps`;
  return `${n(amount)} calories`;
}

// --- ids --------------------------------------------------------------------------------------
//   run-week-30-2026-12-07     30 miles, the week starting Monday Dec 7, 2026
//   run-month-120-2026-12      120 miles, December 2026
//   row-week-20000-2026-12-07  20,000 m on the rower
//   ski-month-60000-2026-12    60,000 m on the SkiErg
//   bike-week-500-2026-12-07   500 air bike calories
const ID_PATTERN = /^(run|row|ski|bike)-(week|month)-(\d{1,7})-(\d{4})-(\d{2})(?:-(\d{2}))?$/;

export const isRunningGoalId = (id) => typeof id === "string" && ID_PATTERN.test(id);

function build({ sport: sportKey, period, amount, start, end }) {
  const sport = goalSport(sportKey);
  const run = sportKey === "run";
  const weekly = period === "week";
  // Joining opens when the previous period starts (so Join can sign up early for this one) and
  // closes when this one starts.
  const previousStart = weekly
    ? addDays(start, -7)
    : start.m === 1
      ? { y: start.y - 1, m: 12, d: 1 }
      : { y: start.y, m: start.m - 1, d: 1 };
  const id = weekly ? `${sportKey}-week-${amount}-${isoDay(start)}` : `${sportKey}-month-${amount}-${start.y}-${pad(start.m)}`;
  const monthName = MONTHS[start.m - 1];
  const words = goalWords(sportKey);
  const what = run ? `Run ${n(amount)} total miles` : `${sport.name} ${n(amount)} total ${words.amountWord}`;
  const description = `${what} ${weekly ? "Monday–Sunday" : "this month"}. Log each ${words.noun} with your ${words.amountWord} and a photo.`;
  const titlePart = goalTitlePart(sportKey, amount);
  return {
    id,
    kind: "running-goal",
    sport: sportKey,
    period: weekly ? "weekly" : "monthly",
    // The goal in the sport's unit (miles, meters or calories).
    goalAmount: amount,
    title: `${weekly ? "Weekly" : "Monthly"} ${titlePart} ${sport.name}`,
    sub: `${sport.category} · ${weekly ? "Weekly" : "Monthly"} goal`,
    category: sport.category,
    goal: goalText(sportKey, amount),
    duration: weekly ? "1 Week" : "1 Month",
    description,
    summary: description,
    startDate: display(start),
    endDate: display(end),
    postedDate: display(start),
    // Exact window in CHALLENGE_TIME_ZONE (challengeDates.js prefers these over the date strings).
    startsAt: midnight(start),
    endsAt: midnight(addDays(end, 1)),
    // Calendar days (YYYY-MM-DD, Central) a logged session's date must fall between.
    startDay: isoDay(start),
    endDay: isoDay(end),
    // "Dec 7 – Dec 13": shown on the cards.
    dateRange: `${shortDay(start)} – ${shortDay(end)}`,
    startLabel: `${weekly ? "Mon, " : ""}${shortDay(start)}`,
    joinOpensAt: midnight(previousStart),
    joinClosesAt: midnight(start),
    // When members who haven't joined get the reminder (JOIN_REMINDER_DAYS_BEFORE_START).
    remindAt: midnight(addDays(start, -JOIN_REMINDER_DAYS_BEFORE_START)),
    prize: `${run ? titlePart.toLowerCase() : `${titlePart} ${sport.name}`} ${weekly ? "weekly" : "monthly"} completion badge`,
    // Completion badge wording (challengeBadges.js), still clear after the period is over.
    badgeTitle: `${titlePart} ${run ? "" : `${sport.name} `}${weekly ? "Week" : "Month"}`,
    badgeDetail: weekly
      ? `${sport.category} · week of ${SHORT_MONTHS[start.m - 1]} ${start.d}, ${start.y}`
      : `${sport.category} · ${monthName} ${start.y}`,
    participants: 0,
    progress: 0,
    joined: false,
    unit: sport.unit,
    accent: "from-rival-red to-rival-red-dim",
    leaderboard: [],
  };
}

// The challenge for an id, or null. Only goals in GOAL_SPORTS resolve, so nobody can join a
// made-up goal (e.g. a 1-mile challenge nobody else is in, to collect a placement bonus).
export function getRunningGoalChallenge(id) {
  const match = typeof id === "string" && id.match(ID_PATTERN);
  if (!match) return null;
  const [, sportKey, period, amountText, y, m, d] = match;
  const sport = GOAL_SPORTS[sportKey];
  const amount = Number(amountText);
  if (period === "week") {
    if (!(sport.weekly.includes(amount) || sport.retiredWeekly?.includes(amount)) || !d) return null;
    const start = { y: Number(y), m: Number(m), d: Number(d) };
    // Must be a real Monday.
    if (isoDay(weekStart(start)) !== `${y}-${m}-${d}`) return null;
    return build({ sport: sportKey, period, amount, start, end: addDays(start, 6) });
  }
  if (!(sport.monthly.includes(amount) || sport.retiredMonthly?.includes(amount)) || d) return null;
  const month = Number(m);
  if (month < 1 || month > 12) return null;
  const start = { y: Number(y), m: month, d: 1 };
  return build({ sport: sportKey, period, amount, start, end: { y: start.y, m: month, d: lastDayOfMonth(start.y, month) } });
}

const sportKeys = (sports) => (sports || Object.keys(GOAL_SPORTS)).filter((key) => GOAL_SPORTS[key]);

function periodSet(monday, y, m, sports) {
  return sportKeys(sports).flatMap((sport) => [
    ...GOAL_SPORTS[sport].weekly.map((amount) => build({ sport, period: "week", amount, start: monday, end: addDays(monday, 6) })),
    ...GOAL_SPORTS[sport].monthly.map((amount) =>
      build({ sport, period: "month", amount, start: { y, m, d: 1 }, end: { y, m, d: lastDayOfMonth(y, m) } })
    ),
  ]);
}

// This week's and this month's challenges, by sport, weekly first, each by goal. `sports`: only
// these sport keys (default all).
export function currentRunningGoalChallenges(now = Date.now(), sports) {
  const today = zonedDate(now);
  return periodSet(weekStart(today), today.y, today.m, sports);
}

// Next week's and next month's challenges (open to join until they start).
export function nextRunningGoalChallenges(now = Date.now(), sports) {
  const today = zonedDate(now);
  const [y, m] = today.m === 12 ? [today.y + 1, 1] : [today.y, today.m + 1];
  return periodSet(addDays(weekStart(today), 7), y, m, sports);
}

// The other tiers of the same sport, period type and week/month: the challenges a member in
// `challenge` can't also join.
export function sameSlotChallengeIds(challenge) {
  if (challenge?.kind !== "running-goal") return [];
  // Custom challenges with tiers: the other tiers of the same challenge.
  if (challenge.custom) return (challenge.tierIds || []).filter((id) => id !== challenge.id);
  const sport = GOAL_SPORTS[challenge.sport || "run"];
  if (!sport) return [];
  const weekly = challenge.period === "weekly";
  const tiers = weekly ? sport.weekly : sport.monthly;
  const slot = weekly ? challenge.startDay : challenge.startDay.slice(0, 7);
  return tiers
    .map((amount) => `${challenge.sport || "run"}-${weekly ? "week" : "month"}-${amount}-${slot}`)
    .filter((id) => id !== challenge.id);
}

// Can members join this goal challenge now? From the previous period's start until its own.
export function isRunningGoalJoinable(challenge, now = Date.now()) {
  return now >= challenge.joinOpensAt && now < challenge.joinClosesAt;
}

// Hasn't started yet (next week's / month's)?
export const isRunningGoalUpcoming = (challenge, now = Date.now()) => now < challenge.startsAt;

// Started: too late to join.
export const isRunningGoalJoinClosed = (challenge, now = Date.now()) => now >= challenge.joinClosesAt;

// Join reminders due right now: one per sport per upcoming week/month that is within
// JOIN_REMINDER_DAYS_BEFORE_START days of starting. `key` names that sport's week/month (so each
// member gets each reminder once), and `challengeIds` are its challenges: members already in any
// of them don't need reminding. `isLaunched(category)` leaves out sports whose category hasn't
// launched.
export function dueJoinReminders(now = Date.now(), isLaunched = () => true) {
  const upcoming = nextRunningGoalChallenges(now);
  return Object.keys(GOAL_SPORTS)
    .filter((sport) => isLaunched(GOAL_SPORTS[sport].category))
    .flatMap((sport) =>
      ["weekly", "monthly"].flatMap((period) => {
        const set = upcoming.filter((c) => c.sport === sport && c.period === period);
        const first = set[0];
        if (!first || now < first.remindAt || now >= first.startsAt) return [];
        const weekly = period === "weekly";
        const monthName = MONTHS[Number(first.startDay.slice(5, 7)) - 1];
        const label = sport === "run" ? "running" : `${GOAL_SPORTS[sport].category} ${GOAL_SPORTS[sport].name}`;
        return [
          {
            // Running's keys predate the other sports: unchanged, so nobody gets one twice.
            key: `${sport === "run" ? "" : `${sport}-`}${weekly ? "week" : "month"}-${first.startDay}`,
            title: weekly ? `Weekly ${label} challenges` : `${monthName} ${label} challenges`,
            body: weekly
              ? "Next week's challenges start Monday — join now!"
              : `${monthName}'s challenges start on the 1st — join now!`,
            challengeIds: set.map((c) => c.id),
          },
        ];
      })
    );
}

// Today's date (YYYY-MM-DD) in the challenge time zone.
export const challengeToday = (now = Date.now()) => isoDay(zonedDate(now));

// Can a session dated `date` (YYYY-MM-DD) be logged to this challenge now? Any day inside the
// challenge window counts (even before the member joined), but not a day that hasn't come yet.
export function isValidRunDate(challenge, date, now = Date.now()) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  if (isoDay(addDays({ y, m, d }, 0)) !== date) return false; // a real calendar day
  return date >= challenge.startDay && date <= challenge.endDay && date <= challengeToday(now);
}

// The day a session counts for: its logged date, or (runs logged before dates existed) the
// Central day it was logged.
export const runDay = (run) => run.date || isoDay(zonedDate(Date.parse(run.at)));

// "Mon, Dec 7" for a YYYY-MM-DD day.
export function formatRunDay(date) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Sessions grouped by day, newest day first: [{ date, miles, runs }] (`miles` is the day's total
// in the sport's unit). Sessions keep their order.
export function groupRunsByDay(runs) {
  const days = new Map();
  for (const run of runs) {
    const day = days.get(run.date) || { date: run.date, miles: 0, runs: [] };
    day.runs.push(run);
    day.miles = roundMiles(day.miles + run.miles);
    days.set(run.date, day);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}
