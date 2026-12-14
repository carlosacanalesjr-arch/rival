// What each challenge action is worth. Shared by the server, which pays them
// (app/lib/server/challengeStore.js), and the challenge page, which explains them.
//
// FINISH RULE (every challenge joined after it shipped; `pointsModel: "finish"` on the record):
// joining and the first entry are worth FINISH_POINTS together, but they stay "pending" until the
// member finishes (Running: reaches the mileage goal; competitive Strength: submits a video). Then
// they're earned (lifetime + spendable). Leaving, or the challenge ending first, drops them.
// Placement bonuses go only to members who finished. Strength training challenges: no points.
// Records from before the rule keep the old one (+1 join, +1 first result, paid straight away), so
// nothing already earned changes.
export const JOIN_POINTS = 1;
export const SUBMIT_POINTS = 1;
export const FINISH_POINTS = JOIN_POINTS + SUBMIT_POINTS;
export const PLACEMENT_BONUS = { 1: 15, 2: 10, 3: 5 };
export const FINISH_POINTS_MODEL = "finish";

// Bump when the join screen's wording changes, so saved agreements say which version was agreed to.
export const JOIN_AGREEMENT_VERSION = "2026-12-14";
