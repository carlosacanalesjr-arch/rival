// Challenge categories, in the order the Challenges tab lists them.
export const CHALLENGE_CATEGORIES = [
  "Running",
  "Biking",
  "SkiErg",
  "Rowing",
  "Olympic Weightlifting",
  "HYROX",
  "DEKA",
  "Strength & Conditioning",
  "Public Safety Prep",
];

// Hand-written challenges (anything that isn't a Running mileage goal, which come from
// app/lib/runningGoals.js). Each needs id, title, category, startDate/endDate ("Dec 1, 2026"),
// participants (start at 0: real joins are counted on top), unit and an empty leaderboard ([]).
export const challenges = [];
