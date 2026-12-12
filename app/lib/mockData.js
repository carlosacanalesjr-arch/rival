import { strengthChallenges } from "@/app/lib/strengthChallenges";

// Challenge categories, their order and their launch switches live in
// app/lib/challengeCategories.js.

// Hand-written challenges (anything that isn't a Running mileage goal, which come from
// app/lib/runningGoals.js). Each needs id, title, category, startDate/endDate ("Dec 1, 2026"),
// participants (start at 0: real joins are counted on top), unit and an empty leaderboard ([]).
// `category` must match a name in challengeCategories.js, or the challenge won't show.
// Strength challenges are written in app/lib/strengthChallenges.js and added here.
export const challenges = [...strengthChallenges];
