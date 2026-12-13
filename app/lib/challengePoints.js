// What each challenge action is worth. Shared by the server, which pays them
// (app/lib/server/challengeStore.js), and the challenge page, which explains them.
export const JOIN_POINTS = 1;
export const SUBMIT_POINTS = 1;
export const PLACEMENT_BONUS = { 1: 15, 2: 10, 3: 5 };
