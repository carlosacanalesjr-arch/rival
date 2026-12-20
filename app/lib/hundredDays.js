// "100 Push-Ups a Day for 100 Days": a Strength training (personal) challenge with a rolling
// start. No "use client": the server (which enforces the rules) and the app share it. It's listed
// with the other training challenges in app/lib/strengthChallenges.js.
//
// How it works:
//   - Each member's 100 days start on the day they join (Central time). Members can join any time.
//   - They pick a version when they join (VERSIONS below): its daily goal is what each day needs.
//   - Every set they log that day adds up ("Today: 75/100"). A day counts once it reaches the goal.
//   - Rest passes: one earned per PASS_EVERY_DAYS days completed, at most MAX_PASSES in a run. A
//     missed day uses a pass automatically if they have one (the day still counts toward the 100);
//     with none left the streak resets, and the next day is Day 1 again (passes reset with it).
//     STRICT_MODE = true turns passes off: every missed day resets the streak.
//   - Badges at MILESTONES (the furthest day reached in any run), the last one being the finish.
//
// Progress is worked out from the member's daily totals each time (never stored), so a missed
// day takes effect as soon as the day is over, whether or not they open the app.

import { CHALLENGE_TIME_ZONE, zonedDate } from "@/app/lib/challengeTimeZone";

export const HUNDRED_DAYS_ID = "strength-100-pushups-100-days";
export const TOTAL_DAYS = 100;
// The first day anyone's 100 days can start (members who join before it start then). It stays
// open to join from then on, with no end date.
export const OPENS_ON = "2026-12-01";
export const CLOSES_ON = "2099-12-31";

// The versions members pick when joining. `key` is saved on their record: don't change it once
// members have joined. The badge shows `label`.
export const VERSIONS = [
  { key: "standard", label: "Standard", goal: 100, detail: "100 push-ups a day" },
  { key: "scaled", label: "Scaled", goal: 100, detail: "100 knee or incline push-ups a day" },
  { key: "half", label: "Half", goal: 50, detail: "50 push-ups a day" },
];

// Rest passes.
export const STRICT_MODE = false;
export const PASS_EVERY_DAYS = 25;
export const MAX_PASSES = 3;

// Badges: the day number reached. The last one is the finish (TOTAL_DAYS).
export const MILESTONES = [7, 30, 50, 100];
export const FINISH_LINE = "You showed up. Moment taken.";

// The evening reminder (Settings → Notifications → daily challenge reminder): from this hour,
// Central time, a member who hasn't hit today's goal gets one in-app reminder.
export const REMINDER_HOUR = 18;

// Logging: today, or yesterday (for a late set logged after midnight), never before the start.
export const BACKFILL_DAYS = 1;
// Most logs in one day, and the largest single log.
export const MAX_LOGS_PER_DAY = 40;
export const MAX_SET = 300;
// Logs older than this many days are folded into daily totals (their photo or video is deleted).
export const KEEP_LOG_DAYS = 30;

export const SAFETY_TIP = "Split your reps through the day. If you feel joint pain, rest and scale down.";

export const isHundredDays = (c) => (typeof c === "string" ? c : c?.id) === HUNDRED_DAYS_ID;
export const versionFor = (key) => VERSIONS.find((v) => v.key === key) || null;
export const dailyGoal = (key) => versionFor(key)?.goal ?? VERSIONS[0].goal;

// --- days (YYYY-MM-DD) --------------------------------------------------------------------------

const pad2 = (n) => String(n).padStart(2, "0");
// Today in Central time, and the hour (0–23) it is there.
export function centralToday(now = Date.now()) {
  const { y, m, d } = zonedDate(now);
  return `${y}-${pad2(m)}-${pad2(d)}`;
}
export function centralHour(now = Date.now()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: CHALLENGE_TIME_ZONE, hour: "numeric", hourCycle: "h23" }).format(new Date(now)));
}
// The day a member's 100 days start when they join now.
export const rollingStartFor = (now = Date.now()) => [centralToday(now), OPENS_ON].sort()[1];

const toUtc = (day) => {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtc = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (day, n) => fromUtc(toUtc(day) + n * 86400000);
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / 86400000);

// { "2027-01-05": 75, ... } from logs ({ date, value }) plus totals already folded (`dayTotals`).
export function dayTotalsFrom(logs = [], folded = {}) {
  const totals = { ...folded };
  for (const l of logs) totals[l.date] = (totals[l.date] || 0) + l.value;
  return totals;
}

// A member's progress. `start`: the day they joined; `totals`: reps per day; `today`: Central.
// Returns:
//   day           today's day number (1–100) in the current run
//   todayTotal    reps logged today; goal: the daily goal
//   todayDone     today's goal reached
//   daysDone      days of the current run that count (goal reached or covered by a pass), today included when done
//   passes        { earned, used, left } in the current run
//   restDays      days covered by a pass in the current run
//   resets        how many times the streak has reset
//   bestDay       the furthest day reached in any run (milestone badges)
//   milestones    the milestone days reached
//   completed     reached the last day; completedOn: the day they did
export function hundredDaysProgress({ start, version, totals = {}, today, strict = STRICT_MODE }) {
  const goal = dailyGoal(version);
  let runStart = start;
  let done = 0; // days counted in this run (goal days + rest days)
  let goalDays = 0;
  let earned = 0;
  let used = 0;
  let restDays = [];
  let resets = 0;
  let bestDay = 0;
  let completedOn = null;
  const earn = () => {
    if (!strict && goalDays % PASS_EVERY_DAYS === 0 && earned < MAX_PASSES) earned += 1;
  };

  // Every day before today is settled.
  for (let day = start; day < today && !completedOn; day = addDays(day, 1)) {
    if ((totals[day] || 0) >= goal) {
      done += 1;
      goalDays += 1;
      earn();
    } else if (!strict && earned - used > 0) {
      used += 1;
      done += 1;
      restDays.push(day);
    } else {
      resets += 1;
      runStart = addDays(day, 1);
      done = 0;
      goalDays = 0;
      earned = 0;
      used = 0;
      restDays = [];
      continue;
    }
    bestDay = Math.max(bestDay, done);
    if (done >= TOTAL_DAYS) completedOn = day;
  }

  const todayTotal = totals[today] || 0;
  const todayDone = !completedOn && todayTotal >= goal && today >= start;
  if (todayDone) {
    done += 1;
    goalDays += 1;
    earn();
    bestDay = Math.max(bestDay, done);
    if (done >= TOTAL_DAYS) completedOn = today;
  }
  const day = completedOn ? TOTAL_DAYS : Math.min(TOTAL_DAYS, todayDone ? done : done + 1);
  return {
    goal,
    day,
    todayTotal,
    todayDone,
    daysDone: Math.min(done, TOTAL_DAYS),
    runStart,
    passes: { earned, used, left: Math.max(0, earned - used) },
    restDays,
    resets,
    bestDay,
    milestones: MILESTONES.filter((m) => bestDay >= m),
    completed: Boolean(completedOn),
    completedOn,
    percent: Math.min(100, Math.floor((Math.min(done, TOTAL_DAYS) / TOTAL_DAYS) * 100)),
  };
}

// Progress from a member's participation (as the server keeps it or the app receives it):
// { rollingStart, version, dayTotals (folded days), logs }. Null before they've joined.
export function progressFor(p, now = Date.now()) {
  if (!p?.rollingStart) return null;
  return hundredDaysProgress({ start: p.rollingStart, version: p.version, totals: dayTotalsFrom(p.logs || [], p.dayTotals || {}), today: centralToday(now) });
}

// The badges for a member's progress (ProfileScreen): one per milestone reached.
export function hundredDaysBadges(challenge, progress, version) {
  const v = versionFor(version);
  return (progress?.milestones || []).map((m) => ({
    id: `hundred-days-${m}`,
    iconId: m === TOTAL_DAYS ? "completion" : `hundred-days-${m}`,
    title: m === TOTAL_DAYS ? `100 Days — ${v?.label || "Standard"}` : `Day ${m} — ${v?.label || "Standard"}`,
    emoji: m === TOTAL_DAYS ? "🏆" : "🔥",
    detail: m === TOTAL_DAYS ? `${FINISH_LINE} · ${v?.detail || ""}` : `100 Push-Ups a Day · ${v?.detail || ""} · Day ${m} reached`,
    earned: true,
    kind: "completion",
  }));
}
