// Every line of the points celebration messages lives here, so it can be edited in one place.
// No "use client": the server uses the same wording for the notification bell.
//
// Where each piece shows up:
//   earned        the pop-up's main line when a member earns points (finished challenge, placement
//                 bonus, program week or program finished, judging). Several awards at once are
//                 added up into one message.
//   tiers         the line under it, based on the Shop's discount tiers (DISCOUNT_TIERS in
//                 app/lib/shop/shopConfig.js) and the member's spendable points
//   pending       a smaller message when points are pending (joining a challenge)
//   notification  the entry saved in the notification bell for each award ("Points updates"
//                 in Settings > Notifications turns these off)
//   reasons       what each award was for, in the bell entry
//
// Words in {braces} are filled in:
//   {points}    points earned (or pending)
//   {pts}       "pt" or "pts" to match {points} (see `unit` below)
//   {total}     the member's spendable points now (what the Shop can spend)
//   {remaining} points still needed for the tier named by {percent}
//   {percent}   a tier's discount, e.g. 10
//   {challenge} {program} {place}  in `reasons` only
import { DISCOUNT_TIERS } from "@/app/lib/shop/shopConfig";

export const POINTS_COPY = {
  unit: { one: "pt", many: "pts" },

  earned: "Congrats! You earned {points} {pts}. You're at {total} points.",

  tiers: {
    // Below the first tier.
    belowFirst: "Only {remaining} more until {percent}% off Kairos gear. Keep going.",
    // Just reached a tier for the first time (or again, after dropping below it). Shows the two
    // buttons below.
    unlocked: "You've unlocked {percent}% off Kairos gear!",
    // Past a tier, on the way to the next one.
    toNext: "{remaining} away from {percent}% off.",
    // At the top tier.
    max: "You've unlocked the max discount, {percent}% off.",
  },

  buttons: {
    shop: "Shop now", // opens the Shop
    save: "Save my points", // closes the message
    close: "Got it", // closes the message when there's no Shop prompt
  },

  pending: "{points} {pts} pending. Finish the challenge to lock them in. Show up.",

  notification: {
    title: "You earned {points} {pts}",
    body: "{reason}. You're at {total} points.",
    button: "Open the Shop", // under each entry in the bell
  },

  reasons: {
    finished_challenge: "Finished {challenge}",
    submitted_result: "Result in for {challenge}",
    placement: "{place} place in {challenge}",
    program_week: "Finished a week of {program}",
    program_complete: "Finished {program}",
    judged_dispute: "Judged a result in {challenge}",
    lift_pr_month: "A PR on video: {challenge}",
    other: "Points earned",
  },

  places: { 1: "1st", 2: "2nd", 3: "3rd" },
};

// Points changes that count as earning (app/lib/server/challengeStore.js addPoints reasons).
// Refunds, take-backs and penalties don't celebrate.
export const CELEBRATED_REASONS = new Set(Object.keys(POINTS_COPY.reasons).filter((r) => r !== "other"));

// Fills {words} in a line. Unknown words are left as they are.
export function fillCopy(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (values[key] ?? values[key] === 0 ? String(values[key]) : match));
}

const unitFor = (points) => (Math.abs(points) === 1 ? POINTS_COPY.unit.one : POINTS_COPY.unit.many);

// What one award was for, e.g. "1st place in December 50 Miles".
export function awardReasonText(award) {
  const template = POINTS_COPY.reasons[award.reason] || POINTS_COPY.reasons.other;
  return fillCopy(template, {
    challenge: award.challengeTitle || "a challenge",
    program: award.programTitle || "a program",
    place: POINTS_COPY.places[award.rank] || "Top 3",
  });
}

// The bell entry for one award: { title, body }.
export function awardNotification(award) {
  const values = { points: award.points, pts: unitFor(award.points), total: award.spendable };
  return {
    title: fillCopy(POINTS_COPY.notification.title, values),
    body: fillCopy(POINTS_COPY.notification.body, { ...values, reason: awardReasonText(award) }),
  };
}

// Where a spendable balance stands against the Shop tiers.
//   prompted: tier percents the member was already shown "unlocked" for (and hasn't dropped below)
// Returns { kind: "belowFirst" | "unlocked" | "toNext" | "max", percent, remaining }.
export function tierStatus(spendable, prompted = []) {
  const reached = DISCOUNT_TIERS.filter((t) => spendable >= t.points);
  const seen = new Set(prompted);
  const fresh = [...reached].reverse().find((t) => !seen.has(t.percent));
  if (fresh) return { kind: "unlocked", percent: fresh.percent, remaining: 0 };
  const next = DISCOUNT_TIERS.find((t) => spendable < t.points);
  if (!next) return { kind: "max", percent: DISCOUNT_TIERS[DISCOUNT_TIERS.length - 1]?.percent ?? 0, remaining: 0 };
  return { kind: reached.length ? "toNext" : "belowFirst", percent: next.percent, remaining: next.points - spendable };
}

// The tier percents a balance has reached (to remember which "unlocked" prompts were shown).
export const reachedTierPercents = (spendable) => DISCOUNT_TIERS.filter((t) => spendable >= t.points).map((t) => t.percent);

// The pop-up's text, from what the server returned (app/api/points/celebration):
//   { earned, pending, spendable, tier } -> { headline, tierLine, pendingLine, showShop }
// `headline` and `tierLine` are null when only pending points came in (the small message).
export function celebrationText({ earned = 0, pending = 0, spendable = 0, tier = null }) {
  const out = { headline: null, tierLine: null, pendingLine: null, showShop: false };
  if (earned > 0) {
    out.headline = fillCopy(POINTS_COPY.earned, { points: earned, pts: unitFor(earned), total: spendable });
    if (tier) {
      out.tierLine = fillCopy(POINTS_COPY.tiers[tier.kind], tier);
      out.showShop = tier.kind === "unlocked";
    }
  }
  if (pending > 0) out.pendingLine = fillCopy(POINTS_COPY.pending, { points: pending, pts: unitFor(pending) });
  return out;
}
