// The 100-day personal daily challenges ("100 Push-Ups a Day for 100 Days", "Air Squats – 100
// Days", "Burpees – 100 Days"): Strength training (personal) challenges with a rolling start. No
// "use client": the server (which enforces the rules) and the app share it. They're listed with the
// other training challenges in app/lib/strengthChallenges.js. Members can do several at once.
//
// How they work (all the same):
//   - Each member's 100 days start on the day they join (Central time). Members can join any time.
//   - They pick a version when they join (`versions` below): its daily goal is what each day needs.
//   - Every set they log that day adds up ("Today: 75/100"). A day counts once it reaches the goal.
//     No proof: it's for accountability.
//   - Rest passes: one earned per PASS_EVERY_DAYS days completed, at most MAX_PASSES in a run. A
//     missed day uses a pass automatically if they have one (the day still counts toward the 100);
//     with none left the streak resets, and the next day is Day 1 again (passes reset with it).
//     STRICT_MODE = true turns passes off: every missed day resets the streak.
//   - Badges at MILESTONES (the furthest day reached in any run), the last one being the finish.
//   - Reminders until the day's goal is done: a pop-up each time the app opens
//     (app/components/DailyChallengeReminder.js) and web push in the afternoon and evening
//     (PUSH_REMINDER_HOURS; app/lib/server/pushStore.js).
//
// Progress is worked out from the member's daily totals each time (never stored), so a missed
// day takes effect as soon as the day is over, whether or not they open the app.
//
// To add one, copy an entry. Don't change an `id` or a version `key` once members have joined:
// their progress is stored under them.

import { CHALLENGE_TIME_ZONE, zonedDate } from "@/app/lib/challengeTimeZone";

export const TOTAL_DAYS = 100;
// The first day anyone's 100 days can start (members who join before it start then). They stay
// open to join from then on, with no end date.
export const OPENS_ON = "2026-12-01";
export const CLOSES_ON = "2099-12-31";

export const SAFETY_TIP = "Split your reps through the day. If you feel joint pain, rest and scale down.";

const SQUAT_STANDARD = [
  "Feet about shoulder-width apart, toes slightly out.",
  "Sit back and down until your hip crease is below your knees.",
  "Stand all the way up, hips and knees locked out at the top.",
  "Heels stay on the floor the whole time.",
];
const BURPEE_STANDARD = [
  "Chest and thighs touch the floor at the bottom.",
  "Jump or step your feet back in, then stand up.",
  "Finish with a small jump and a clap overhead, hips fully open.",
  "Scaled: step back and step in instead of jumping, no push-up needed.",
];

// `exercise`: what the reps are called ("push-ups"). `versions`: what members pick; `goal` is the
// daily goal, `label` shows on the badges. `standard`: the movement standard shown on the page.
export const DAILY_CHALLENGES = [
  {
    id: "strength-100-pushups-100-days",
    title: "100 Push-Ups a Day for 100 Days",
    short: "Push-Ups",
    exercise: "push-ups",
    versions: [
      { key: "standard", label: "Standard", goal: 100, detail: "100 push-ups a day" },
      { key: "scaled", label: "Scaled", goal: 100, detail: "100 knee or incline push-ups a day" },
      { key: "half", label: "Half", goal: 50, detail: "50 push-ups a day" },
    ],
    standard: "push-ups",
  },
  {
    id: "strength-air-squats-100-days",
    title: "Air Squats – 100 Days",
    short: "Air Squats",
    exercise: "air squats",
    versions: [
      { key: "standard", label: "Standard", goal: 200, detail: "200 air squats a day" },
      { key: "scaled", label: "Scaled", goal: 100, detail: "100 air squats a day" },
      { key: "half", label: "Half", goal: 50, detail: "50 air squats a day" },
    ],
    standard: SQUAT_STANDARD,
  },
  {
    id: "strength-burpees-100-days",
    title: "Burpees – 100 Days",
    short: "Burpees",
    exercise: "burpees",
    versions: [
      { key: "standard", label: "Standard", goal: 50, detail: "50 burpees a day" },
      { key: "scaled", label: "Scaled", goal: 25, detail: "25 step-back burpees a day" },
      { key: "advanced", label: "Advanced", goal: 100, detail: "100 burpees a day" },
    ],
    standard: BURPEE_STANDARD,
  },
];

// The push-ups challenge's id (kept from when it was the only one).
export const HUNDRED_DAYS_ID = DAILY_CHALLENGES[0].id;

// Rest passes.
export const STRICT_MODE = false;
export const PASS_EVERY_DAYS = 25;
export const MAX_PASSES = 3;

// Badges: the day number reached. The last one is the finish (TOTAL_DAYS).
export const MILESTONES = [7, 30, 50, 100];
export const FINISH_LINE = "You showed up. Moment taken.";

// Push reminders (Settings → Notifications): Central hours to send one if the day's goal isn't
// done, the afternoon one and the evening one. Each is sent once a day.
export const PUSH_REMINDER_HOURS = [15, 19];

// Logging: today, or yesterday (for a late set logged after midnight), never before the start.
export const BACKFILL_DAYS = 1;
// Most logs in one day, and the largest single log.
export const MAX_LOGS_PER_DAY = 40;
export const MAX_SET = 500;
// Logs older than this many days are folded into daily totals.
export const KEEP_LOG_DAYS = 30;

const idOf = (c) => (typeof c === "string" ? c : c?.challengeId || c?.id);
export const dailyChallengeConfig = (c) => DAILY_CHALLENGES.find((d) => d.id === idOf(c)) || null;
// Any of the 100-day challenges (a challenge, a participation record, or an id).
export const isHundredDays = (c) => Boolean(dailyChallengeConfig(c));
export const versionsFor = (c) => dailyChallengeConfig(c)?.versions || [];
export const versionFor = (c, key) => versionsFor(c).find((v) => v.key === key) || null;
export const dailyGoal = (c, key) => versionFor(c, key)?.goal ?? versionsFor(c)[0]?.goal ?? 100;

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
export function hundredDaysProgress({ start, goal = 100, totals = {}, today, strict = STRICT_MODE }) {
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
// { challengeId, rollingStart, version, dayTotals (folded days), logs }. Null before they've joined.
export function progressFor(p, now = Date.now()) {
  if (!p?.rollingStart || !isHundredDays(p)) return null;
  return hundredDaysProgress({
    start: p.rollingStart,
    goal: dailyGoal(p, p.version),
    totals: dayTotalsFrom(p.logs || [], p.dayTotals || {}),
    today: centralToday(now),
  });
}

// What's left today for each of the member's daily challenges (the pop-up and push reminders):
// [{ id, title, exercise, day, done, goal }] for those started, not finished, goal not reached.
export function dueToday(participations, now = Date.now()) {
  const today = centralToday(now);
  return participations
    .filter((p) => p && isHundredDays(p) && !p.disqualified && !p.completedAt && p.rollingStart <= today)
    .map((p) => ({ p, progress: progressFor(p, now), config: dailyChallengeConfig(p) }))
    .filter(({ progress }) => progress && !progress.todayDone && !progress.completed)
    .map(({ p, progress, config }) => ({
      id: p.challengeId,
      title: config.title,
      exercise: config.exercise,
      day: progress.day,
      done: progress.todayTotal,
      goal: progress.goal,
    }));
}

// "Day 12: 40/100 push-ups done."
export const dueLine = (d) => `Day ${d.day}: ${d.done}/${d.goal} ${d.exercise} done.`;

// The badges for a member's progress (ProfileScreen): one per milestone reached.
export function hundredDaysBadges(challenge, progress, version) {
  const config = dailyChallengeConfig(challenge);
  const v = versionFor(challenge, version);
  const label = v?.label || "Standard";
  return (progress?.milestones || []).map((m) => ({
    id: `${config?.id || "hundred-days"}-day-${m}`,
    iconId: m === TOTAL_DAYS ? "completion" : `hundred-days-${m}`,
    title: m === TOTAL_DAYS ? `100 Days of ${config?.short || "Push-Ups"} — ${label}` : `Day ${m} · ${config?.short || "Push-Ups"} — ${label}`,
    emoji: m === TOTAL_DAYS ? "🏆" : "🔥",
    detail: m === TOTAL_DAYS ? `${FINISH_LINE} · ${v?.detail || ""}` : `${config?.title || ""} · ${v?.detail || ""} · Day ${m} reached`,
    earned: true,
    kind: "completion",
  }));
}
