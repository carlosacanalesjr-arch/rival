import { zonedDate, zonedMidnight } from "@/app/lib/challengeTimeZone";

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

// Every week runs Monday 12:00 AM to Sunday 11:59 PM, and every month the 1st 12:00 AM to the last
// day 11:59 PM, in CHALLENGE_TIME_ZONE (app/lib/challengeTimeZone.js: Central). The window is the
// same for everyone, whenever they join.

// JOINING: a week's/month's challenges can be joined any time before they start, and joining
// closes the moment they start (Monday 12:00 AM / the 1st 12:00 AM). Once a period starts, Join
// signs members up for the next one (it opens as soon as the current one starts).

// JOIN REMINDER: how many days before a week/month starts members who haven't joined any of its
// challenges get an in-app reminder (3 = Friday for weekly, 3 days before the 1st for monthly).
export const JOIN_REMINDER_DAYS_BEFORE_START = 3;

// Limits on one logged run. Members can log as many runs a day as they like (two-a-days): each is
// its own entry with its own miles and photo. A single run over REVIEW_MILES_PER_RUN still counts,
// but goes to the admin review queue (/admin/flags); MAX_MILES_PER_RUN only stops typos.
export const REVIEW_MILES_PER_RUN = 50;
export const MAX_MILES_PER_RUN = 200;
export const MAX_RUNS_PER_CHALLENGE = 200;

// ONE LOG, EVERY CHALLENGE: a logged run counts toward every open running challenge the member has
// joined whose window includes the run's day (e.g. this week's and this month's). Deleting it
// takes it off all of them.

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

// --- ids --------------------------------------------------------------------------------------
//   run-week-30-2026-12-07   30 miles, the week starting Monday Dec 7, 2026
//   run-month-120-2026-12    120 miles, December 2026
const ID_PATTERN = /^run-(week|month)-(\d{1,4})-(\d{4})-(\d{2})(?:-(\d{2}))?$/;

export const isRunningGoalId = (id) => typeof id === "string" && ID_PATTERN.test(id);

function build({ period, miles, start, end }) {
  const weekly = period === "week";
  // Joining opens when the previous period starts (so Join can sign up early for this one) and
  // closes when this one starts.
  const previousStart = weekly
    ? addDays(start, -7)
    : start.m === 1
      ? { y: start.y - 1, m: 12, d: 1 }
      : { y: start.y, m: start.m - 1, d: 1 };
  const id = weekly ? `run-week-${miles}-${isoDay(start)}` : `run-month-${miles}-${start.y}-${pad(start.m)}`;
  const monthName = MONTHS[start.m - 1];
  const description = weekly
    ? `Run ${miles} total miles Monday–Sunday. Log each run with your miles and a photo.`
    : `Run ${miles} total miles this month. Log each run with your miles and a photo.`;
  return {
    id,
    kind: "running-goal",
    period: weekly ? "weekly" : "monthly",
    goalMiles: miles,
    title: weekly ? `Weekly ${miles}-Mile Run` : `Monthly ${miles}-Mile Run`,
    sub: `Running · ${weekly ? "Weekly" : "Monthly"} goal`,
    category: "Running",
    goal: `${miles} miles`,
    duration: weekly ? "1 Week" : "1 Month",
    description,
    summary: description,
    startDate: display(start),
    endDate: display(end),
    postedDate: display(start),
    // Exact window in CHALLENGE_TIME_ZONE (challengeDates.js prefers these over the date strings).
    startsAt: midnight(start),
    endsAt: midnight(addDays(end, 1)),
    // Calendar days (YYYY-MM-DD, Central) a logged run's date must fall between.
    startDay: isoDay(start),
    endDay: isoDay(end),
    // "Dec 7 – Dec 13": shown on the cards.
    dateRange: `${shortDay(start)} – ${shortDay(end)}`,
    startLabel: `${weekly ? "Mon, " : ""}${shortDay(start)}`,
    joinOpensAt: midnight(previousStart),
    joinClosesAt: midnight(start),
    // When members who haven't joined get the reminder (JOIN_REMINDER_DAYS_BEFORE_START).
    remindAt: midnight(addDays(start, -JOIN_REMINDER_DAYS_BEFORE_START)),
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
  return build({ period, miles, start, end: { y: start.y, m: month, d: lastDayOfMonth(start.y, month) } });
}

const weekFrom = (monday, miles) => build({ period: "week", miles, start: monday, end: addDays(monday, 6) });
const monthFrom = (y, m, miles) =>
  build({ period: "month", miles, start: { y, m, d: 1 }, end: { y, m, d: lastDayOfMonth(y, m) } });

// This week's and this month's challenges, weekly first, each by goal.
export function currentRunningGoalChallenges(now = Date.now()) {
  const today = zonedDate(now);
  const monday = weekStart(today);
  return [
    ...WEEKLY_GOAL_MILES.map((miles) => weekFrom(monday, miles)),
    ...MONTHLY_GOAL_MILES.map((miles) => monthFrom(today.y, today.m, miles)),
  ];
}

// Next week's and next month's challenges (open to join until they start).
export function nextRunningGoalChallenges(now = Date.now()) {
  const today = zonedDate(now);
  const nextMonday = addDays(weekStart(today), 7);
  const [y, m] = today.m === 12 ? [today.y + 1, 1] : [today.y, today.m + 1];
  return [
    ...WEEKLY_GOAL_MILES.map((miles) => weekFrom(nextMonday, miles)),
    ...MONTHLY_GOAL_MILES.map((miles) => monthFrom(y, m, miles)),
  ];
}

// Can members join this running goal now? From the previous period's start until its own.
export function isRunningGoalJoinable(challenge, now = Date.now()) {
  return now >= challenge.joinOpensAt && now < challenge.joinClosesAt;
}

// Hasn't started yet (next week's / month's)?
export const isRunningGoalUpcoming = (challenge, now = Date.now()) => now < challenge.startsAt;

// Started: too late to join.
export const isRunningGoalJoinClosed = (challenge, now = Date.now()) => now >= challenge.joinClosesAt;

// Join reminders due right now: one per upcoming week/month that is within
// JOIN_REMINDER_DAYS_BEFORE_START days of starting. `key` names that week/month (so each member
// gets each reminder once), and `challengeIds` are its challenges: members already in any of them
// don't need reminding.
export function dueJoinReminders(now = Date.now()) {
  const upcoming = nextRunningGoalChallenges(now);
  return ["weekly", "monthly"].flatMap((period) => {
    const set = upcoming.filter((c) => c.period === period);
    const first = set[0];
    if (!first || now < first.remindAt || now >= first.startsAt) return [];
    const weekly = period === "weekly";
    const monthName = MONTHS[Number(first.startDay.slice(5, 7)) - 1];
    return [
      {
        key: `${weekly ? "week" : "month"}-${first.startDay}`,
        title: weekly ? "Weekly running challenges" : `${monthName} running challenges`,
        body: weekly
          ? "Next week's challenges start Monday — join now!"
          : `${monthName}'s challenges start on the 1st — join now!`,
        challengeIds: set.map((c) => c.id),
      },
    ];
  });
}

// Today's date (YYYY-MM-DD) in the challenge time zone.
export const challengeToday = (now = Date.now()) => isoDay(zonedDate(now));

// Can a run dated `date` (YYYY-MM-DD) be logged to this challenge now? Any day inside the
// challenge window counts (even before the member joined), but not a day that hasn't come yet.
export function isValidRunDate(challenge, date, now = Date.now()) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  if (isoDay(addDays({ y, m, d }, 0)) !== date) return false; // a real calendar day
  return date >= challenge.startDay && date <= challenge.endDay && date <= challengeToday(now);
}

// The day a run counts for: its logged date, or (runs logged before dates existed) the Central
// day it was logged.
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

// Miles rounded to hundredths, so 0.1 + 0.2 shows as 0.3.
export const roundMiles = (n) => Math.round(n * 100) / 100;

// "24.5 / 30 mi"
export function formatMilesProgress(total, goal) {
  return `${roundMiles(total || 0).toLocaleString("en-US")} / ${goal.toLocaleString("en-US")} mi`;
}

// Runs grouped by day, newest day first: [{ date, miles, runs }]. Runs keep their order.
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
