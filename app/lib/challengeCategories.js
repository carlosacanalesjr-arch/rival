// Challenge categories and their launch switches, all in one place. No "use client", so server
// code imports it too: the API refuses joins, results and runs in a category that hasn't launched
// (except from trainer/admin accounts, app/lib/trainerAccess.js); the app only displays it.

// ---------------------------------------------------------------------------------------------
// CATEGORIES
// ---------------------------------------------------------------------------------------------
// The Challenges page dropdown, in this order. Each has its own launch switch:
//   launched: true   live: members see its challenges and can join them
//   launched: false  members see a "Coming Soon" badge and a "Challenges coming soon" message and
//                    can't join anything in it. Trainer/admin accounts can still open it and
//                    see its challenges, to set them up before launch.
//
// To launch a category, flip its `launched` to true. To add one, add a line: `name` must match
// the `category` on its challenges in mockData.js (and the icon name in CategoryIcon.js).
// A category that isn't listed here doesn't show anywhere, and its challenges can't be joined.
//
// Strength's challenges are in app/lib/strengthChallenges.js.
export const CHALLENGE_CATEGORIES = [
  { name: "Running", launched: true },
  { name: "HYROX", launched: false },
  { name: "DEKA", launched: false },
  { name: "Olympic Weightlifting", launched: false },
  { name: "Strength", launched: true },
  // Fitness Challenges, Agency Assessments and Academy Readiness badges (app/lib/safetyPrep.js).
  // Linked with the Public Safety Prep programs (programChallenges.js).
  { name: "Safety Prep", launched: false },
  // Removed for now (they're still programs). To bring one back, uncomment its line.
  // { name: "Strength & Conditioning", launched: false },
  // { name: "Pilates", launched: false },
];

export function getChallengeCategory(name) {
  return CHALLENGE_CATEGORIES.find((c) => c.name === name) || null;
}

// Whether members can see and join challenges in this category.
export function isChallengeCategoryLaunched(name) {
  return Boolean(getChallengeCategory(name)?.launched);
}

// Whether this account can open the category's challenges: anyone once it's launched, and
// trainer/admin accounts for any listed category before then.
export function canOpenChallengeCategory(name, isTrainer) {
  const category = getChallengeCategory(name);
  if (!category) return false;
  return category.launched || Boolean(isTrainer);
}

// Same check for one challenge, by its category. Custom challenges (Admin > Challenges) are open to
// everyone once published, whatever their category: publishing is the launch.
export function canOpenChallenge(challenge, isTrainer) {
  if (challenge?.custom) return Boolean(getChallengeCategory(challenge.category)) || Boolean(isTrainer);
  return canOpenChallengeCategory(challenge?.category, isTrainer);
}
