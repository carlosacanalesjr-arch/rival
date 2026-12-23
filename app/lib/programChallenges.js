// Programs ↔ challenges, all in one place. No "use client": the server (daily reminders) and the
// app (suggestions and prompts) share it.
//
// When a member trains in a program whose category is linked below:
//   - Starting it (and isn't in any of the linked category's challenges): a "Want to compete while
//     you train?" suggestion with the challenges they can join. "Not now" twice stops it for that
//     program (SUGGESTION_MAX_DISMISSALS).
//   - Checking a day off while in one of its challenges: "Nice work! Log this run for your
//     challenge?", which opens the challenge's log form. Nothing is logged automatically.
//   - The daily challenge reminder (Settings) also reminds them, PROGRAM_LOG_REMINDER_DELAY_HOURS
//     after checking a day off, if they haven't logged anything to that challenge for today.
// Nothing shows until both sides are live: the program category has launched (programsData.js)
// and the challenge category has launched (challengeCategories.js).
import { canOpenChallengeCategory } from "@/app/lib/challengeCategories";
import { TRAINING_KIND } from "@/app/lib/strengthChallenges";

// ---------------------------------------------------------------------------------------------
// LINKS: program category -> challenge category. Add a line to link another one.
// ---------------------------------------------------------------------------------------------
export const PROGRAM_CHALLENGE_LINKS = {
  Running: "Running",
  // Row / SkiErg and Bike goals (runningGoals.js): start showing once HYROX / DEKA challenges launch.
  HYROX: "HYROX",
  DEKA: "DEKA",
  // Strength & Conditioning programs are Coming Soon: this starts working when they launch.
  "Strength & Conditioning": "Strength",
  // Fire Department Prep and Law Enforcement Prep: Safety Prep challenges and agency assessments.
  "Public Safety Prep": "Safety Prep",
};

// Per program: the challenges to suggest first (catalog bases, testCatalog.js) and the agency
// assessments to suggest (agency keys, safetyPrep.js; ones the admin removed or hid are skipped).
export const PROGRAM_FOCUS = {
  p17: {
    challenges: ["t-sp-stair-3min", "t-sp-drag-time", "t-sp-carry-time", "t-sp-step-5min", "t-sp-row-2000m"],
    agencies: ["firefighter-cpat"],
  },
  p18: {
    challenges: ["t-sp-run-1-5mi", "t-sp-pushups-1min", "t-sp-situps-1min", "t-sp-run-300m", "t-sp-step-5min"],
    agencies: ["border-patrol-agent", "cbp-officer", "texas-dps-trooper", "fbi-special-agent"],
  },
};

// The program's focus challenges first (keeping the order otherwise).
export function focusFirst(challenges, programId) {
  const order = PROGRAM_FOCUS[programId]?.challenges || [];
  if (!order.length) return challenges;
  const rank = (c) => {
    const i = order.findIndex((base) => c.id.startsWith(`${base}-`));
    return i === -1 ? order.length : i;
  };
  return [...challenges].sort((a, b) => rank(a) - rank(b));
}

// "Not now" this many times and the suggestion never shows again for that program.
export const SUGGESTION_MAX_DISMISSALS = 2;

// How long after checking off a program day the daily reminder waits before reminding the member
// to log it (they may still be on their way to log it themselves).
export const PROGRAM_LOG_REMINDER_DELAY_HOURS = 2;

// Challenge kinds a program workout can be logged to (a running goal's run, a Strength training
// challenge's log). Competitive Strength is a one-off video, not a log.
export const LOGGABLE_KINDS = new Set(["running-goal", TRAINING_KIND]);

// ---------------------------------------------------------------------------------------------

export const linkedChallengeCategory = (programCategory) => PROGRAM_CHALLENGE_LINKS[programCategory] || null;

// Wording per challenge category: "run" for Running, "workout" for everything else.
export function linkWords(challengeCategory) {
  const running = challengeCategory === "Running";
  return {
    noun: running ? "run" : "workout",
    logLabel: running ? "Log run" : "Log workout",
    suggestTitle: "Want to compete while you train?",
    suggestLine: `Join ${/^[aeiou]/i.test(challengeCategory) ? "an" : "a"} ${challengeCategory.toLowerCase()} challenge.`,
    promptTitle: `Nice work! Log this ${running ? "run" : "workout"} for your challenge?`,
  };
}

// The rest take the app's challenge list (ChallengesContext: `joined`, `open`, `ended`, ...).

// The linked challenge category, if members (or this trainer) can use it right now.
export function liveChallengeCategory(program, isTrainer) {
  const category = linkedChallengeCategory(program?.category);
  return category && canOpenChallengeCategory(category, isTrainer) ? category : null;
}

// In any of the category's challenges that haven't ended (including ones not started yet)?
export const isInCategoryChallenge = (challenges, category) =>
  challenges.some((c) => c.category === category && c.joined && !c.ended && !c.disqualified);

// Challenges in the category the member can join right now, soonest first.
export function joinableInCategory(challenges, category) {
  const startOf = (c) => (Number.isFinite(c.startsAt) ? c.startsAt : Date.parse(c.startDate) || 0);
  return challenges
    .filter((c) => c.category === category && !c.joined && c.joinable && !c.ended)
    .sort((a, b) => startOf(a) - startOf(b) || (a.goalAmount || 0) - (b.goalAmount || 0));
}

// Joined, open challenges in the category a workout can be logged to.
export const loggableInCategory = (challenges, category) =>
  challenges.filter((c) => c.category === category && c.joined && c.open && !c.disqualified && LOGGABLE_KINDS.has(c.kind));
