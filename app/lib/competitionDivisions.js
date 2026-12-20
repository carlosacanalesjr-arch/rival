// Competition divisions: a challenge whose members pick a group when they join, each group with
// its own leaderboard (HYROX Wall Balls: Open / Pro, app/lib/hyroxWallBalls.js; DEKA Box
// Step/Jump Overs once split: Step-overs / Jump-overs, app/lib/dekaTests.js).
// `challenge.divisionNoun` names the group in the app ("division" unless set).

export const competitionDivisionLabel = (challenge, key) =>
  challenge?.competitionDivisions?.find((d) => d.key === key)?.label || null;

export const divisionNoun = (challenge) => challenge?.divisionNoun || "division";
