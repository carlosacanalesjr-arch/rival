// Leaderboard divisions, for every challenge. No "use client": the server and the app share it.
//
// Every leaderboard has an Overall view plus Men / Women and age-group views. The division views
// are display only: placement bonuses (15 / 10 / 5, app/lib/challengePoints.js) go to the top 3
// OVERALL in each challenge.
//
// Gender and birth year come from the member's Settings (profiles.sex and member_birth_years,
// supabase/migrations/20270102000000_hyrox_machine_tests.sql). The server saves only the division
// (gender + age group) with each participation, refreshed whenever the member joins, submits, logs
// or saves Settings, so no leaderboard or API ever shows a birth year. Members who haven't set
// them appear in Overall only.

// Turn on to pay placement bonuses (and run the top-3 video review) per division instead: the top
// 3 Men and the top 3 Women in each challenge would each get 15 / 10 / 5. Off: top 3 overall only.
export const DIVISION_AWARDS = false;

export const DIVISIONS = [
  { key: "male", label: "Men" },
  { key: "female", label: "Women" },
];

export const AGE_GROUPS = [
  { key: "u30", label: "Under 30", min: 0, max: 29 },
  { key: "30-39", label: "30–39", min: 30, max: 39 },
  { key: "40-49", label: "40–49", min: 40, max: 49 },
  { key: "50+", label: "50+", min: 50, max: 200 },
];

// Age for the challenge: how old the member turns in the year it starts.
export function ageGroupFor(birthYear, year) {
  const by = Number(birthYear);
  if (!Number.isInteger(by) || by < 1900) return null;
  const age = year - by;
  return AGE_GROUPS.find((g) => age >= g.min && age <= g.max)?.key || null;
}

export const divisionLabel = (sex) => DIVISIONS.find((d) => d.key === sex)?.label || null;
export const ageGroupLabel = (key) => AGE_GROUPS.find((g) => g.key === key)?.label || null;

// The year a challenge's age groups use.
export function challengeYear(challenge) {
  if (typeof challenge?.startDay === "string") return Number(challenge.startDay.slice(0, 4));
  if (Number.isFinite(challenge?.startsAt)) return new Date(challenge.startsAt).getUTCFullYear();
  const t = new Date(challenge?.startDate || Date.now());
  return Number.isNaN(t.getTime()) ? new Date().getUTCFullYear() : t.getFullYear();
}
