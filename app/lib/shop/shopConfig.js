// Shop and points-redemption settings, all in one place. No "use client", so server code imports
// it too: the server enforces every rule below, the app only displays them.

// ---------------------------------------------------------------------------------------------
// LAUNCH SWITCH
// ---------------------------------------------------------------------------------------------
// false: members see "Shop is coming soon" and the server refuses their redemptions. Trainer/admin
//        accounts (app/lib/trainerAccess.js) have full access. Business accounts can still add
//        products and ads at /shop/manage.
// true:  live for every signed-in member.
export const SHOP_LAUNCHED = true;

// ---------------------------------------------------------------------------------------------
// CATEGORIES
// ---------------------------------------------------------------------------------------------
// The chips at the top of the Shop, in this order. Each has its own launch switch:
//   launched: true   members can open it (once SHOP_LAUNCHED is on too)
//   launched: false  members see a "Coming Soon" badge and can't open it. Trainer/admin accounts
//                    can open it and add products to it ahead of launch.
//
// To add a category, add a line. `id` is what's saved on each product: lowercase letters, numbers
// and dashes, at most 40 characters. No SQL is needed. Don't change an id once products use it
// (those products would drop out of the Shop); change the label instead.
// Points and discounts work the same in every category.
export const SHOP_CATEGORIES = [
  { id: "kairos-general", label: "Kairos General", launched: true },
  { id: "running", label: "Running", launched: true },
  { id: "pilates", label: "Pilates", launched: true },
  // { id: "hyrox", label: "HYROX", launched: false },
  // { id: "public-safety-prep", label: "Public Safety Prep", launched: false },
];

// Where products go when no category is picked. Products added before categories existed are in
// it too (the database fills it in for them).
export const DEFAULT_CATEGORY_ID = "kairos-general";

// ---------------------------------------------------------------------------------------------
// Discount tiers: spend `points` spendable points for `percent` off one order. Keep them sorted
// from cheapest to most expensive.
// ---------------------------------------------------------------------------------------------
export const DISCOUNT_TIERS = [
  { percent: 10, points: 25 },
  { percent: 15, points: 50 },
  { percent: 20, points: 100 },
];

// Largest discount one code can give, in dollars, however big the order.
export const MAX_DISCOUNT_PER_ORDER = 15;

// One redemption per member per calendar month. The month is counted in this time zone.
export const REDEMPTIONS_PER_MONTH = 1;
export const REDEMPTION_TIME_ZONE = "America/Chicago"; // Central, like every challenge (challengeTimeZone.js)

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

// Who can add, edit and remove Shop products (every category): trainer/admin accounts only.
// The database enforces the same rule (supabase/migrations/20261214000000_shop_products_trainer_only.sql).
export function canManageProducts(user) {
  return Boolean(user) && Boolean(user.isTrainer);
}

// Who manages home-screen ad banners here: trainer/admin accounts. Partners with the Advertiser
// feature submit theirs for approval in their partner area (/business), not here.
export function canManageAds(user) {
  return Boolean(user) && Boolean(user.isTrainer);
}

// Who can open /shop/manage at all.
export function canOpenShopManage(user) {
  return canManageProducts(user) || canManageAds(user);
}

// --- categories ---

export function getCategory(id) {
  return SHOP_CATEGORIES.find((c) => c.id === id) || null;
}

// Whether this user can open a category's products (and redeem them). Unknown ids (a category
// removed from SHOP_CATEGORIES) stay closed to everyone.
export function canOpenCategory(user, categoryOrId) {
  const category = typeof categoryOrId === "string" ? getCategory(categoryOrId) : categoryOrId;
  if (!category || !user) return false;
  return category.launched || Boolean(user.isTrainer);
}
