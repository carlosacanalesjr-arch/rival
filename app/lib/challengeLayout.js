// How challenges are grouped and ordered on the Challenges page, the full challenge menu
// (/challenges/browse) and Home. No "use client": the server reads the pins too.
//
//   Sections (each shows SECTION_SIZE cards and a "See all" link to the menu):
//     Starting soon   weekly / monthly goal challenges open to join
//     Compete         max reps, for time, machine tests (points and a leaderboard)
//     Personal        100-day and training challenges (no points)
//   Order within a section: pinned first (Admin > Challenges > Pin), then the soonest start (ones
//   already running count as starting now), then the most joined.
//
// Pins are saved in challenge_templates under "challenge_pins" ({ ids: [...] };
// supabase/migrations/20270106000000_strength_max_tests_and_pins.sql). A pin is a challenge id
// without its month ("strength-max-air-squats-30s"), so it keeps pinning the same test every month.
import { challengeStartsAt } from "@/app/lib/challengeDates";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import { canOpenChallenge, getChallengeCategory } from "@/app/lib/challengeCategories";
import { isPublished } from "@/app/lib/customChallenges";

// Why members can't see this challenge yet, or null when they can: its category hasn't launched
// ("Coming Soon"), it's a draft or scheduled custom challenge ("Draft"), or it's hidden ("Hidden").
// Trainer/admin accounts see these anyway, with an "Admin preview" label (AdminPreviewBadge.js).
export function memberHiddenReason(c) {
  if (!c) return null;
  if (!canOpenChallenge(c, false)) return getChallengeCategory(c.category) ? "Coming Soon" : "Not launched";
  if (!isPublished(c)) return "Draft";
  if (c.hidden && !c.joined) return "Hidden";
  return null;
}

export const SECTION_SIZE = 3;
export const MAX_PINS = 12;

// The menu's category filter. Other categories (Olympic Weightlifting) still show in the results,
// with their Coming Soon badge.
export const CATEGORY_FILTERS = ["Running", "HYROX", "DEKA", "Strength"];

export const TYPE_FILTERS = [
  { key: "goal", label: "Goal" },
  { key: "max", label: "Max reps" },
  { key: "time", label: "For time" },
  { key: "personal", label: "Personal" },
];
export const LENGTH_FILTERS = [
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
  { key: "100-day", label: "100-day" },
];
export const JOINED_FILTERS = [
  { key: "yes", label: "Joined" },
  { key: "no", label: "Not joined" },
];

// The small headings inside an opened category on the Challenges page, in order.
export const CATEGORY_GROUPS = [
  { key: "weekly", title: "Weekly" },
  { key: "monthly", title: "Monthly" },
  { key: "max", title: "Max reps" },
  { key: "time", title: "For time" },
  { key: "personal", title: "Personal (100-day)" },
];

// Which of those a challenge goes under: competitive tests by type (Max reps / For time),
// personal and 100-day challenges under Personal, goal challenges by their length.
export function groupOf(c) {
  const type = challengeType(c);
  if (type !== "goal") return type;
  return challengeLength(c) === "weekly" ? "weekly" : "monthly";
}

// A category's page on the Challenges tab: /challenges/category/<slug>. "mine" and "past" are the
// My Challenges and Past Challenges lists.
export const categorySlug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const categoryUrl = (name) => `/challenges/category/${categorySlug(name)}`;

export const SECTIONS = [
  { key: "soon", title: "Starting soon", hint: "Weekly and monthly goals open to join", filters: { type: ["goal"], joined: "no" } },
  { key: "compete", title: "Compete", hint: "Max reps, for time and machine tests", filters: { type: ["max", "time"] } },
  { key: "personal", title: "Personal", hint: "100-day and training challenges", filters: { type: ["personal"] } },
];

// --- pins ---------------------------------------------------------------------------------------
const pins = { ids: [] };

// A challenge id without a trailing month (-YYYY-MM): what a pin is saved as.
export const pinKey = (id) => String(id || "").replace(/-\d{4}-\d{2}$/, "");

export function cleanPins(raw) {
  const ids = Array.isArray(raw?.ids) ? raw.ids : [];
  return { ids: [...new Set(ids.filter((id) => typeof id === "string" && /^[a-z0-9-]{1,120}$/.test(id)).map(pinKey))].slice(0, MAX_PINS) };
}

export function applyChallengePins(raw) {
  Object.assign(pins, cleanPins(raw));
}

export const pinnedIds = () => pins.ids;

// Where the challenge sits among the pins (0 = first), or -1.
export const pinRank = (c) => pins.ids.indexOf(pinKey(c?.id));

// --- classification -----------------------------------------------------------------------------
// "goal" | "max" | "time" | "personal"
export function challengeType(c) {
  if (c.kind === "running-goal") return "goal";
  if (isTrainingChallenge(c) || c.hundredDays) return "personal";
  if (c.custom && !c.pointsEnabled) return "personal";
  if (c.lowerIsBetter || c.scoreFormat === "time" || c.scoreFormat === "time-tenths") return "time";
  return "max";
}

const DAY_MS = 86400000;

// "weekly" | "monthly" | "100-day" | null (other lengths).
export function challengeLength(c) {
  if (c.hundredDays || c.rolling) return "100-day";
  if (c.period === "weekly" || c.period === "monthly") return c.period;
  const start = challengeStartsAt(c);
  const end = Number.isFinite(c.endsAt) ? c.endsAt : Date.parse(c.endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const days = Math.round((end - start) / DAY_MS) + 1;
  if (days <= 8) return "weekly";
  if (days <= 31) return "monthly";
  return null;
}

// Listed on the page / in the menu: not ended (unless `past`), and goal challenges only while they
// can be joined or the member is in them (the same rule the page always used).
export function isListed(c) {
  if (c.ended) return false;
  if (c.kind !== "running-goal") return true;
  if (c.upcoming) return true;
  return Boolean(c.open && (c.joined || c.joinable));
}

export const isPast = (c) => Boolean(c.ended && (c.kind !== "running-goal" || c.joined));

// Pinned first, then the soonest start (running ones count as `now`), then the most joined.
export function orderChallenges(list, now) {
  const startOf = (c) => {
    if (c.rolling) return now;
    const t = challengeStartsAt(c);
    return Number.isFinite(t) ? Math.max(t, now) : now;
  };
  return [...list].sort((a, b) => {
    const pa = pinRank(a);
    const pb = pinRank(b);
    if (pa !== pb) return pa === -1 ? 1 : pb === -1 ? -1 : pa - pb;
    return startOf(a) - startOf(b) || (b.participants || 0) - (a.participants || 0) || a.title.localeCompare(b.title);
  });
}

// Does a challenge match the menu's filters? `filters`: { categories: [], type: [], length: [],
// joined: "yes" | "no" | null }.
export function matchesFilters(c, f) {
  if (f.categories?.length && !f.categories.includes(c.category)) return false;
  if (f.type?.length && !f.type.includes(challengeType(c))) return false;
  if (f.length?.length && !f.length.includes(challengeLength(c))) return false;
  if (f.joined === "yes" && !c.joined) return false;
  if (f.joined === "no" && c.joined) return false;
  return true;
}

// The section a challenge goes in on the Challenges page, or null.
export function sectionOf(c) {
  const type = challengeType(c);
  if (type === "goal") return c.joinable && !c.joined ? "soon" : null;
  return type === "personal" ? "personal" : "compete";
}

// The menu's URL for a set of filters (what "See all" links to).
export function browseUrl(filters = {}) {
  const params = new URLSearchParams();
  if (filters.categories?.length) params.set("category", filters.categories.join(","));
  if (filters.type?.length) params.set("type", filters.type.join(","));
  if (filters.length?.length) params.set("length", filters.length.join(","));
  if (filters.joined) params.set("joined", filters.joined);
  if (filters.past) params.set("past", "1");
  const s = params.toString();
  return `/challenges/browse${s ? `?${s}` : ""}`;
}

// The URL's search params -> filters (unknown values are dropped).
export function filtersFromParams(params = {}) {
  const list = (v, allowed) =>
    String(v || "")
      .split(",")
      .filter((x) => allowed.includes(x));
  return {
    categories: String(params.category || "").split(",").filter(Boolean).slice(0, 10),
    type: list(params.type, TYPE_FILTERS.map((t) => t.key)),
    length: list(params.length, LENGTH_FILTERS.map((t) => t.key)),
    joined: ["yes", "no"].includes(params.joined) ? params.joined : null,
    past: params.past === "1",
  };
}
