// Challenges that come from the database rather than from code: custom challenges made in
// Admin > Challenges, and the admin's pause / end-early controls on any challenge. No imports and
// no "use client": runningGoals.js, strengthChallenges.js, the server (challengeStore.js) and the
// app all read it. It is filled by app/lib/customChallenges.js (setChallengeData), on the server
// from app/lib/server/customChallengeStore.js and in the app from ChallengesContext.js. Until the
// migration is run it stays empty, and everything works as before.

const state = {
  // Built custom challenges by id (one per tier).
  challenges: new Map(),
  // Custom goal challenges' "sports" (unit, limits, words) by sport key ("cc:<id>").
  sports: new Map(),
  // Admin controls on any challenge id: { paused, hidden, endedEarlyAt (ms) }.
  controls: new Map(),
  version: 0,
};

export function replaceRegistry({ challenges, sports, controls }) {
  state.challenges = challenges;
  state.sports = sports;
  state.controls = controls;
  state.version += 1;
}

export const registeredChallenge = (id) => state.challenges.get(id) || null;
export const registeredChallenges = () => [...state.challenges.values()];
// The builder's preview (Admin > Challenges) registers the sport of the challenge being edited
// here, so the preview reads like the real thing before it's saved.
const previewSports = new Map();
export const setPreviewSport = (key, sport) => previewSports.set(key, sport);
export const registeredSport = (key) => state.sports.get(key) || previewSports.get(key) || null;
export const challengeControl = (id) => state.controls.get(id) || null;
export const registryVersion = () => state.version;

// Applies the admin's controls to a challenge built from code (running goals, Strength): ended
// early moves its end (and last log day) up; paused stops joins and new results; hidden takes it
// off the list for members who aren't in it (and stops joins).
export function withControls(challenge) {
  if (!challenge) return challenge;
  const control = state.controls.get(challenge.id);
  if (!control) return challenge;
  let next = challenge;
  if (control.paused) next = { ...next, paused: true };
  if (control.hidden) next = { ...next, hidden: true };
  if (Number.isFinite(control.endedEarlyAt)) {
    const planned = Number.isFinite(next.endsAt) ? next.endsAt : null;
    if (planned == null || control.endedEarlyAt < planned) {
      const endDay = new Date(control.endedEarlyAt - 1).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
      next = {
        ...next,
        endsAt: control.endedEarlyAt,
        endedEarly: true,
        ...(next.endDay ? { endDay: endDay < next.startDay ? next.startDay : endDay } : {}),
        endDate: new Date(control.endedEarlyAt - 1).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "America/Chicago",
        }),
        ...(Number.isFinite(next.joinClosesAt) ? { joinClosesAt: Math.min(next.joinClosesAt, control.endedEarlyAt) } : {}),
      };
    }
  }
  return next;
}
