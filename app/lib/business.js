// Kairos partners (business accounts approved by the admin). Shared by the browser and the server,
// so nothing browser-only here. Storage: supabase/migrations/20270113000000_business_partners.sql.

export const BUSINESS_MIGRATION = "20270113000000_business_partners.sql";

export const FEATURES = {
  event_host: { label: "Event Host", hint: "Post competitions, races and fitness events on Explore" },
  advertiser: { label: "Advertiser", hint: "Ad banners and Explore deals" },
};
export const FEATURE_KEYS = Object.keys(FEATURES);

export const BUSINESS_TYPES = [
  "Gym or box",
  "Race or event organizer",
  "Studio",
  "Coach or trainer",
  "Brand or retailer",
  "Nutrition or wellness",
  "Other",
];

// What a host picks for an event, and the Explore type it files under (app/lib/eventTypes.js).
export const EVENT_FORMATS = [
  { id: "competition", label: "Competition", hint: "HYROX, DEKA, CrossFit, throwdowns", type: "races" },
  { id: "race", label: "Race", hint: "5K, 10K, half, marathon, trail, OCR", type: "races" },
  { id: "fitness", label: "Fitness event", hint: "Group workouts, meetups, clinics", type: "community" },
];
export const eventFormatLabel = (id) => EVENT_FORMATS.find((f) => f.id === id)?.label || null;

// "YYYY-MM-DD" today, in UTC (the database checks end dates the same way).
export const todayUtc = (now = new Date()) => now.toISOString().slice(0, 10);

// One feature grant ({ endsOn } or null) -> "active" | "expired" | "off".
export function featureStatus(grant, today = todayUtc()) {
  if (!grant) return "off";
  return !grant.endsOn || grant.endsOn >= today ? "active" : "expired";
}

// Plan prices the admin keeps for later (no payments in the app yet).
export const PLAN_PERIODS = { month: "per month", year: "per year", event: "per event", once: "one-time" };
export const DEFAULT_PLANS = [
  { id: "event_host", name: "Event Host", priceCents: null, period: "month", note: "" },
  { id: "advertiser", name: "Advertiser", priceCents: null, period: "month", note: "" },
];

export function cleanPlans(list) {
  const plans = (Array.isArray(list) ? list : DEFAULT_PLANS).slice(0, 8).map((p, i) => ({
    id: String(p?.id || `plan_${i + 1}`).replace(/[^a-z0-9_]/gi, "").slice(0, 40) || `plan_${i + 1}`,
    name: String(p?.name || "").slice(0, 60),
    priceCents: Number.isInteger(p?.priceCents) && p.priceCents >= 0 && p.priceCents <= 100000000 ? p.priceCents : null,
    period: PLAN_PERIODS[p?.period] ? p.period : "month",
    note: String(p?.note || "").slice(0, 200),
  }));
  return plans.filter((p) => p.name.trim());
}

export const formatPlanPrice = (p) =>
  p.priceCents == null ? "Not set" : `$${(p.priceCents / 100).toLocaleString("en-US", { minimumFractionDigits: p.priceCents % 100 ? 2 : 0 })} ${PLAN_PERIODS[p.period]}`;

export const isHttpsUrl = (s) => /^https:\/\/[^\s/]+\.[^\s]+$/.test(String(s || "").trim());
