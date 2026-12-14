// Which programs connect to which challenges, and the wording of the prompts that connect them.
// No "use client": the server's daily reminder reads it too.
//
// A program links to the challenges of one category. With a link:
//   - Starting the program, a member who isn't in any of those challenges is asked once if they
//     want to join one (ProgramChallengeSuggestion.js). Two "Not now"s and it stops for that program.
//   - Checking off a workout, a member who is in one is asked to log it there (it opens the log
//     form; they still enter it and add the photo themselves).
//   - The daily challenge reminder (Settings > Notifications) also reminds them if they finished a
//     workout today and haven't logged anything to that challenge yet today.
//
// To connect another program category when its challenges launch, add a line below. Nothing shows
// until the challenge category has launched (app/lib/challengeCategories.js) and the program
// category is out of Coming Soon (app/lib/programsData.js).
import { canOpenChallengeCategory } from "@/app/lib/challengeCategories";

export const PROGRAM_CHALLENGE_LINKS = {
  Running: {
    challengeCategory: "Running",
    // Challenge kinds a workout can be logged to (running mileage goals).
    loggableKinds: ["running-goal"],
    suggestionTitle: "Want to compete while you train?",
    suggestionText: "Join a running challenge.",
    reminderText: "Nice work! Log this run for your challenge?",
    reminderButton: "Log run",
    notificationTitle: "Log today's run",
    notificationBody: (programTitle) => `You finished a ${programTitle} workout today. Log it so it counts toward your challenge.`,
  },
  "Strength & Conditioning": {
    challengeCategory: "Strength",
    loggableKinds: ["strength-training"],
    suggestionTitle: "Want to compete while you train?",
    suggestionText: "Join a strength challenge.",
    reminderText: "Nice work! Log this workout for your challenge?",
    reminderButton: "Log workout",
    notificationTitle: "Log today's workout",
    notificationBody: (programTitle) => `You finished a ${programTitle} workout today. Log it so it counts toward your challenge.`,
  },
};

// The link for a program (by its category), or null if it has none or its challenges haven't launched.
export function linkForProgram(program, isTrainer = false) {
  const link = program && PROGRAM_CHALLENGE_LINKS[program.category];
  if (!link || !canOpenChallengeCategory(link.challengeCategory, isTrainer)) return null;
  return link;
}

// The challenges (as ChallengesContext lists them) in a link's category.
export const linkedChallenges = (link, challenges) => challenges.filter((c) => c.category === link.challengeCategory);

// Joined challenges a workout can be logged to right now (open, not removed).
export const loggableChallenges = (link, challenges) =>
  linkedChallenges(link, challenges).filter(
    (c) => c.joined && c.open && !c.disqualified && link.loggableKinds.includes(c.kind)
  );

// Is the member in any of the link's challenges that hasn't ended (running now or upcoming)?
export const inLinkedChallenge = (link, challenges) =>
  linkedChallenges(link, challenges).some((c) => c.joined && !c.ended && !c.disqualified);

// Challenges to suggest: ones they can join now, upcoming first, mixing kinds (e.g. next week's
// and next month's Running goals take turns) so the short list shows the range.
export function suggestedChallenges(link, challenges, limit = 4) {
  const joinable = linkedChallenges(link, challenges).filter((c) => !c.joined && !c.ended && c.joinable !== false);
  const ordered = [...joinable.filter((c) => c.upcoming), ...joinable.filter((c) => !c.upcoming)];
  const groups = new Map();
  for (const c of ordered) {
    const key = c.period || c.kind || "other";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const lists = [...groups.values()];
  const mixed = [];
  for (let i = 0; mixed.length < limit && lists.some((l) => i < l.length); i++) {
    for (const list of lists) if (i < list.length && mixed.length < limit) mixed.push(list[i]);
  }
  return mixed;
}
