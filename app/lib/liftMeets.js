// Olympic Weightlifting online meets: NOT BUILT YET. This file fixes the shape a meet will take, so
// the challenge builder (Admin > Challenges, customChallenges.js) and the stored data can carry one
// when it's built. No "use client": the server and the app share it.
//
// A meet is a custom challenge of type "meet" (CUSTOM_TYPES, offered as "coming later" for now).
// Its settings live in the custom challenge's `def.meet` (custom_challenges.def is JSON, so no
// table change is needed):
//   lifts                     which lifts are contested, e.g. ["snatch", "clean-jerk"] (liftLog.js)
//   attemptsPerLift           ATTEMPTS_PER_LIFT (3)
//   divisions                 { gender, ageGroup, bodyweightClass }: what splits the competitors
//   minCompetitorsPerDivision awards (places, points) only in a division with at least this many
//                             competitors (default 3)
//   bodyweightClasses         the classes used (default BODYWEIGHT_CLASSES)
//
// Each competitor's entry will be kept on their participant record as `meet`:
//   { bodyweightKg, division: { sex, ageGroup, bodyweightClass },
//     attempts: { <lift>: [{ kg, videoPath, at, result: "good" | "no_lift" | null }, ... x3] } }
// A lift's result is its heaviest good attempt; the total is the sum of every lift's result (a
// lift with no good attempt means no total). Ranked by total within the division (ties: the
// lighter bodyweight first, then the earlier last good attempt).
import { LIFTS } from "@/app/lib/liftLog";

export const MEET_TYPE = "meet";
export const MEETS_AVAILABLE = false;
export const ATTEMPTS_PER_LIFT = 3;
export const DEFAULT_MIN_COMPETITORS = 3;
export const MEET_LIFTS = LIFTS.filter((l) => l.key === "snatch" || l.key === "clean-jerk").map((l) => l.key);

// IWF bodyweight classes (kg). The last is "over": e.g. "110+".
export const BODYWEIGHT_CLASSES = {
  men: ["60", "65", "71", "79", "88", "94", "110", "110+"],
  women: ["48", "53", "58", "63", "69", "77", "86", "86+"],
};

// The class a bodyweight falls in: the first class at or above it, else the "+" class.
export function bodyweightClassFor(sex, bodyweightKg, classes = BODYWEIGHT_CLASSES) {
  const list = classes[sex === "women" ? "women" : "men"];
  const bw = Number(bodyweightKg);
  if (!Number.isFinite(bw) || bw <= 0) return null;
  return list.find((c) => !c.endsWith("+") && bw <= Number(c)) || list[list.length - 1];
}

// The division a competitor is in, as a key ("men|35-39|79"); a split the meet doesn't use is "*".
export function meetDivisionKey(settings, { sex, ageGroup, bodyweightClass }) {
  const d = settings.divisions;
  return [d.gender ? sex || "?" : "*", d.ageGroup ? ageGroup || "?" : "*", d.bodyweightClass ? bodyweightClass || "?" : "*"].join("|");
}

// Whether a division is big enough for awards.
export const divisionAwardsOn = (settings, competitors) => competitors >= settings.minCompetitorsPerDivision;

// A lift's result from its attempts: the heaviest good one, or null.
export function liftResult(attempts = []) {
  const good = attempts.filter((a) => a?.result === "good").map((a) => Number(a.kg));
  return good.length ? Math.max(...good) : null;
}

// The meet settings, cleaned (the builder saves these in def.meet).
export function cleanMeetSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const lifts = [...new Set((Array.isArray(r.lifts) ? r.lifts : MEET_LIFTS).filter((k) => LIFTS.some((l) => l.key === k)))];
  const min = Math.round(Number(r.minCompetitorsPerDivision));
  const d = r.divisions && typeof r.divisions === "object" ? r.divisions : {};
  return {
    lifts: lifts.length ? lifts : MEET_LIFTS,
    attemptsPerLift: ATTEMPTS_PER_LIFT,
    divisions: { gender: d.gender !== false, ageGroup: d.ageGroup !== false, bodyweightClass: d.bodyweightClass !== false },
    minCompetitorsPerDivision: Number.isFinite(min) && min >= 1 && min <= 50 ? min : DEFAULT_MIN_COMPETITORS,
    bodyweightClasses: BODYWEIGHT_CLASSES,
  };
}
