// Shop and points-redemption settings, all in one place. No "use client", so server code imports
// it too: the server enforces every rule below, the app only displays them.

// ---------------------------------------------------------------------------------------------
// LAUNCH SWITCH
// ---------------------------------------------------------------------------------------------
// false: members see "Shop is coming soon" and the server refuses their redemptions. Trainer/admin
//        accounts (app/lib/trainerAccess.js) have full access. Business accounts can still add
//        products and ads at /shop/manage.
// true:  live for every signed-in member.
export const SHOP_LAUNCHED = false;

// ---------------------------------------------------------------------------------------------
// Discount tiers: spend `points` spendable points for `percent` off one order. Keep them sorted
// from cheapest to most expensive.
// ---------------------------------------------------------------------------------------------
export const DISCOUNT_TIERS = [
  { percent: 10, points: 10 },
  { percent: 15, points: 25 },
  { percent: 20, points: 40 },
];

// Largest discount one code can give, in dollars, however big the order.
export const MAX_DISCOUNT_PER_ORDER = 15;

// One redemption per member per calendar month. The month is counted in this time zone.
export const REDEMPTIONS_PER_MONTH = 1;
export const REDEMPTION_TIME_ZONE = "UTC";

// A code expires this many days after it's created. If it's never used, its points go back to
// the member's spendable balance.
export const CODE_EXPIRY_DAYS = 30;

// Spendable points expire after this many months with no activity (earning or redeeming).
// Lifetime points never expire.
export const SPENDABLE_INACTIVITY_MONTHS = 12;

// ---------------------------------------------------------------------------------------------
// Earning from programs (challenge points are in app/lib/server/challengeStore.js).
// Each week and each program earns once per account.
// ---------------------------------------------------------------------------------------------
export const PROGRAM_WEEK_POINTS = 1;
export const PROGRAM_COMPLETE_POINTS = 5;

// ---------------------------------------------------------------------------------------------
// Helpers shared by the app and the server
// ---------------------------------------------------------------------------------------------
export function formatUsd(amount) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

export function getTier(points) {
  return DISCOUNT_TIERS.find((t) => t.points === Number(points)) || null;
}

// Dollars off a product at a tier, capped at MAX_DISCOUNT_PER_ORDER.
export function discountFor(priceCents, percent) {
  const raw = Math.round((priceCents * percent) / 100) / 100;
  return Math.min(raw, MAX_DISCOUNT_PER_ORDER);
}

// Best tier this balance can pay for, or null.
export function bestAffordableTier(balance) {
  return [...DISCOUNT_TIERS].reverse().find((t) => balance >= t.points) || null;
}

// The next tier above what this balance can pay for, or null once every tier is affordable.
export function nextTier(balance) {
  return DISCOUNT_TIERS.find((t) => balance < t.points) || null;
}

// "2026-12" for the month `date` falls in, in REDEMPTION_TIME_ZONE.
export function monthKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: REDEMPTION_TIME_ZONE, year: "numeric", month: "2-digit" })
    .formatToParts(date)
    .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.year}-${parts.month}`;
}

// Who sees the full Shop right now.
export function canUseShop(user) {
  return Boolean(user) && (SHOP_LAUNCHED || Boolean(user.isTrainer));
}

// Who can add products and ads.
export function canSellInShop(user) {
  return Boolean(user) && (Boolean(user.isTrainer) || Boolean(user.isBusiness));
}
