// Running mileage-goal challenges: settings and the code that builds each week's and month's
// challenges. No "use client", so the server (which enforces every rule) and the app share it.
//
// There are no levels. Every week and every month a fresh set of challenges opens, one per goal
// below. Members join, log each run (miles + a photo of their watch/app), and their runs add up
// toward the goal. Hitting the goal earns a completion badge; the leaderboard ranks by total miles.
// Points are the same as every other challenge (app/lib/server/challengeStore.js).

// ---------------------------------------------------------------------------------------------
// GOALS: edit these lists to change the challenges. Each number is one challenge.
// ---------------------------------------------------------------------------------------------
// Change goals between periods if you can: a goal removed mid-week (or mid-month) stops showing
// right away, and its leaderboard and end-of-period bonuses for that period go with it.
export const WEEKLY_GOAL_MILES = [20, 30, 40, 50]; // Monday to Sunday
export const MONTHLY_GOAL_MILES = [80, 120, 160, 200]; // calendar month

// Weeks start Monday 00:00 and months on the 1st at 00:00 in this time zone.
export const RUNNING_TIME_ZONE = "America/Denver";

// Limits on one logged run.
export const MAX_MILES_PER_RUN = 100;
export const MAX_RUNS_PER_CHALLENGE = 200;

// ---------------------------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const pad = (n) => String(n).padStart(2, "0");

// The calendar date (y, m 1-12, d) it is in RUNNING_TIME_ZONE at `ms`.
function zonedDate(ms) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: RUNNING_TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  })
    .formatToParts(new Date(ms))
    .reduce((acc, p) => ({ ...acc, [p.type]: Number(p.value) }), {});
  return { y: parts.year, m: parts.month, d: parts.day };
}

// How far RUNNING_TIME_ZONE is ahead of UTC at `ms`, in ms.
function zoneOffset(ms) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: RUNNING_TIME_ZONE,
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

// The instant midnight starts on (y, m, d) in RUNNING_TIME_ZONE (DST-safe).
function zonedMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d);
  let at = guess - zoneOffset(guess);
  at = guess - zoneOffset(at);
  return at;
}

// Plain calendar arithmetic on (y, m, d), independent of any time zone.
function addDays({ y, m, d }, days) {
  const t = new Date(Date.UTC(y, m - 1, d) + days * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const display = ({ y, m, d }) => `${SHORT_MONTHS[m - 1]} ${d}, ${y}`;
const isoDay = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;

// The Monday starting the week that `day` falls in.
function weekStart(day) {
  const weekday = new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

// --- ids --------------------------------------------------------------------------------------
//   run-week-30-2026-12-07   30 miles, the week starting Monday Dec 7, 2026
//   run-month-120-2026-12    120 miles, December 2026
const ID_PATTERN = /^run-(week|month)-(\d{1,4})-(\d{4})-(\d{2})(?:-(\d{2}))?$/;

export const isRunningGoalId = (id) => typeof id === "string" && ID_PATTERN.test(id);

function build({ period, miles, start, end }) {
  const weekly = period === "week";
  const id = weekly ? `run-week-${miles}-${isoDay(start)}` : `run-month-${miles}-${start.y}-${pad(start.m)}`;
  const monthName = MONTHS[start.m - 1];
  return {
    id,
    kind: "running-goal",
    period: weekly ? "weekly" : "monthly",
    goalMiles: miles,
    title: weekly ? `${miles} Miles This Week` : `${miles} Miles in ${monthName}`,
    sub: `Running · ${weekly ? "Weekly" : "Monthly"} goal`,
    category: "Running",
    goal: `${miles} miles`,
    duration: weekly ? "1 Week" : "1 Month",
    description: weekly
      ? `Run ${miles} miles between Monday and Sunday. Log every run with its miles and a photo of your watch or app: they add up toward your goal.`
      : `Run ${miles} miles in ${monthName}. Log every run with its miles and a photo of your watch or app: they add up toward your goal.`,
    summary: weekly
      ? `Run ${miles} miles this week. Every run you log adds up.`
      : `Run ${miles} miles in ${monthName}. Every run you log adds up.`,
    startDate: display(start),
    endDate: display(end),
    postedDate: display(start),
    // Exact window in RUNNING_TIME_ZONE (challengeDates.js prefers these over the date strings).
    startsAt: zonedMidnight(start.y, start.m, start.d),
    endsAt: (() => {
      const next = addDays(end, 1);
      return zonedMidnight(next.y, next.m, next.d);
    })(),
    prize: `${miles}-mile ${weekly ? "weekly" : "monthly"} completion badge`,
    // Completion badge wording (challengeBadges.js), still clear after the period is over.
    badgeTitle: weekly ? `${miles}-Mile Week` : `${miles}-Mile Month`,
    badgeDetail: weekly
      ? `Running · week of ${SHORT_MONTHS[start.m - 1]} ${start.d}, ${start.y}`
      : `Running · ${monthName} ${start.y}`,
    participants: 0,
    progress: 0,
    joined: false,
    unit: "mi",
    accent: "from-rival-red to-rival-red-dim",
    leaderboard: [],
  };
}

// The challenge for an id, or null. Only goals in the lists above resolve, so nobody can join a
// made-up goal (e.g. a 1-mile challenge nobody else is in, to collect a placement bonus).
export function getRunningGoalChallenge(id) {
  const match = typeof id === "string" && id.match(ID_PATTERN);
  if (!match) return null;
  const [, period, milesText, y, m, d] = match;
  const miles = Number(milesText);
  if (period === "week") {
    if (!WEEKLY_GOAL_MILES.includes(miles) || !d) return null;
    const start = { y: Number(y), m: Number(m), d: Number(d) };
    // Must be a real Monday.
    if (isoDay(weekStart(start)) !== `${y}-${m}-${d}`) return null;
    return build({ period, miles, start, end: addDays(start, 6) });
  }
  if (!MONTHLY_GOAL_MILES.includes(miles) || d) return null;
  const month = Number(m);
  if (month < 1 || month > 12) return null;
  const start = { y: Number(y), m: month, d: 1 };
  const lastDay = new Date(Date.UTC(start.y, month, 0)).getUTCDate();
  return build({ period, miles, start, end: { y: start.y, m: month, d: lastDay } });
}

// This week's and this month's challenges, weekly first, each by goal.
export function currentRunningGoalChallenges(now = Date.now()) {
  const today = zonedDate(now);
  const monday = weekStart(today);
  const lastDay = new Date(Date.UTC(today.y, today.m, 0)).getUTCDate();
  return [
    ...WEEKLY_GOAL_MILES.map((miles) => build({ period: "week", miles, start: monday, end: addDays(monday, 6) })),
    ...MONTHLY_GOAL_MILES.map((miles) =>
      build({ period: "month", miles, start: { y: today.y, m: today.m, d: 1 }, end: { y: today.y, m: today.m, d: lastDay } })
    ),
  ];
}

// Miles rounded to hundredths, so 0.1 + 0.2 shows as 0.3.
export const roundMiles = (n) => Math.round(n * 100) / 100;

// "24.5 / 30 mi"
export function formatMilesProgress(total, goal) {
  return `${roundMiles(total || 0).toLocaleString("en-US")} / ${goal.toLocaleString("en-US")} mi`;
}
