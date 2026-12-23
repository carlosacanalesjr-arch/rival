// How challenges are grouped and ordered on the Challenges page, the full challenge menu
// (/challenges/browse) and Home. No "use client": the server reads the pins too.
//
//   Sections (each shows SECTION_SIZE cards and a "See all" link to the menu):
//     Starting soon   weekly / monthly goal challenges open to join
//     Compete         max reps, for time, machine tests (points and a leaderboard)
//     Personal        100-day and training challenges (no points)
//   Order everywhere (orderChallenges): by group, always Weekly, Monthly, Daily (100-day), Max reps,
//   For time (CATEGORY_GROUPS); inside a group, pinned first (Admin > Challenges > Pin), then
//   easiest to hardest (difficultyOf: the goal amount, a for-time test's distance, a max test's
//   duration), then by title.
//
// Pins are saved in challenge_templates under "challenge_pins" ({ ids: [...] };
// supabase/migrations/20270106000000_strength_max_tests_and_pins.sql). A pin is a challenge id
// without its month ("strength-max-air-squats-30s"), so it keeps pinning the same test every month.
import { challengeStartsAt } from "@/app/lib/challengeDates";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import { canOpenChallenge, getChallengeCategory } from "@/app/lib/challengeCategories";
import { isPublished } from "@/app/lib/customChallenges";
import { versionsFor } from "@/app/lib/hundredDays";
import { formatKeyOf, formatSiblings } from "@/app/lib/challengeFormats";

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
// A category's preview on the Challenges page: up to this many, one per group.
export const PREVIEW_SIZE = 4;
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

// The groups (a category page's tabs, the headings in a list), always in this order. `tab`: the
// short tab label.
export const CATEGORY_GROUPS = [
  { key: "weekly", title: "Weekly", tab: "Weekly" },
  { key: "monthly", title: "Monthly", tab: "Monthly" },
  { key: "daily", title: "Daily (100-day)", tab: "Daily" },
  { key: "max", title: "Max reps", tab: "Max" },
  { key: "time", title: "For time", tab: "For time" },
  { key: "lifts", title: "Lift PRs", tab: "Lift PRs" },
];
export const GROUP_KEYS = CATEGORY_GROUPS.map((g) => g.key);

// Which of those a challenge goes under: competitive tests by type (Max reps / For time), 100-day
// challenges under Daily, the rest (goal and personal challenges) by their length; anything longer
// than a week goes under Monthly.
export function groupOf(c) {
  // Olympic Weightlifting PR tracking (app/lib/liftLog.js): ongoing, no month.
  if (c.liftLog) return "lifts";
  const type = challengeType(c);
  if (type === "max" || type === "time") return type;
  const length = challengeLength(c);
  if (length === "100-day") return "daily";
  return length === "weekly" ? "weekly" : "monthly";
}

// A category's page: /challenges/<slug> (/challenges/running). "mine" and "past" are the My
// Challenges and Past Challenges lists.
export const categorySlug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const categoryUrl = (name) => `/challenges/${categorySlug(name)}`;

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

// How hard a challenge is, for ordering inside its group (bigger is harder): a goal's amount (miles,
// meters, calories), a for-time test's distance in meters, a max test's duration in seconds, a
// 100-day challenge's daily goal. Read from the challenge's own fields, else from its title
// ("5,000m", "30 Seconds", "1 Minute"). Infinity when there's nothing to go on (those go last).
const titleNumber = (title, re, scale = 1) => {
  const m = String(title || "").match(re);
  return m ? Number(m[1].replace(/,/g, "")) * scale : null;
};
export function difficultyOf(c) {
  const type = challengeType(c);
  const first = (...xs) => xs.find((x) => Number.isFinite(x) && x > 0) ?? Infinity;
  if (type === "goal") return first(Number(c.goalAmount), Number(c.target?.value), titleNumber(c.title, /(\d[\d,.]*)\s*(?:mi|miles|m|meters|cal)\b/i));
  if (type === "time") {
    return first(
      Number(c.hyroxTest?.meters),
      Number(c.distanceMeters),
      Number(c.meters),
      titleNumber(c.title, /(\d[\d,.]*)\s*km\b/i, 1000),
      titleNumber(c.title, /(\d[\d,]*)\s*m\b/i),
      titleNumber(c.title, /(\d[\d,.]*)\s*(?:mi|mile)s?\b/i, 1609)
    );
  }
  if (type === "max") {
    return first(
      Number(c.seconds),
      Number(c.hyroxTest?.seconds),
      Number(c.dekaTest?.seconds),
      Number(c.wallBallTest?.seconds),
      titleNumber(c.title, /(\d+)\s*(?:-\s*)?(?:s|sec|secs|second|seconds)\b/i),
      titleNumber(c.title, /(\d+)\s*(?:-\s*)?(?:min|mins|minute|minutes)\b/i, 60)
    );
  }
  return first(Number(c.liftLog?.order), Number(versionsFor(c)[0]?.goal), Number(c.target?.value), Number(c.goalAmount), Number(c.distanceMeters));
}

// The order everywhere: group (CATEGORY_GROUPS), then pinned first, then easiest to hardest, then
// the soonest start (running ones count as `now`), then the title.
export function orderChallenges(list, now) {
  const startOf = (c) => {
    if (c.rolling) return now;
    const t = challengeStartsAt(c);
    return Number.isFinite(t) ? Math.max(t, now) : now;
  };
  const keyed = list.map((c) => ({ c, group: GROUP_KEYS.indexOf(groupOf(c)), pin: pinRank(c), hard: difficultyOf(c), start: startOf(c) }));
  keyed.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    if (a.pin !== b.pin) return a.pin === -1 ? 1 : b.pin === -1 ? -1 : a.pin - b.pin;
    if (a.hard !== b.hard) return a.hard === Infinity ? 1 : b.hard === Infinity ? -1 : a.hard - b.hard;
    return a.start - b.start || a.c.title.localeCompare(b.c.title);
  });
  return keyed.map((k) => k.c);
}

// Categories whose preview is a fixed pick instead of one per group: `size` challenges, the
// admin's pinned ones first, then `defaults` (format bases: one movement each), then the rest in
// order. Olympic Weightlifting has a single group (Lift PRs), so it shows its three main lifts.
export const PREVIEW_PICKS = {
  "Olympic Weightlifting": { size: 3, defaults: ["t-owl-snatch", "t-owl-clean-jerk", "t-owl-back-squat"] },
};

const baseOf = (c) => c.formatGroup?.base || pinKey(c.id);
// Pin order of a challenge, or of its first pinned format (a collapsed movement row); -1 if none.
const pinOrder = (c) => {
  const ranks = [c.id, ...(c.formatOptions || []).map((o) => o.id)].map((id) => pins.ids.indexOf(pinKey(id))).filter((r) => r !== -1);
  return ranks.length ? Math.min(...ranks) : -1;
};

// A category's preview on the Challenges page: the first challenge of each group, in group order,
// up to `size` (or the category's PREVIEW_PICKS).
export function previewOf(ordered, size = PREVIEW_SIZE, category = null) {
  const pick = category && PREVIEW_PICKS[category];
  if (pick) {
    const out = [];
    const add = (c) => c && !out.includes(c) && out.length < pick.size && out.push(c);
    ordered
      .filter((c) => pinOrder(c) !== -1)
      .sort((a, b) => pinOrder(a) - pinOrder(b))
      .forEach(add);
    pick.defaults.forEach((base) => add(ordered.find((c) => baseOf(c) === base)));
    ordered.forEach(add);
    return out;
  }
  const seen = new Set();
  const out = [];
  for (const c of ordered) {
    const g = groupOf(c);
    if (seen.has(g)) continue;
    seen.add(g);
    out.push(c);
    if (out.length >= size) break;
  }
  return out;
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

// --- formats (app/lib/challengeFormats.js) ------------------------------------------------------
// One entry per movement (and per list group: a movement whose formats fall under both Max reps and
// For time, like the HYROX Row, shows under each). The entry is the first format there, with every
// format of the movement as `formatOptions` (in order) and `title` the movement's name. A movement
// with a single format left (the others switched off or ended) stays as it is.
export function collapseFormats(ordered, all = ordered) {
  const seen = new Set();
  const out = [];
  for (const c of ordered) {
    const key = formatKeyOf(c);
    if (!key) {
      out.push(c);
      continue;
    }
    const slot = `${key}|${groupOf(c)}`;
    if (seen.has(slot)) continue;
    seen.add(slot);
    const options = formatSiblings(c, all);
    if (options.length < 2) {
      out.push(c);
      continue;
    }
    out.push({
      ...c,
      title: c.formatGroup.name,
      formatOptions: options.map((o) => ({ id: o.id, label: o.formatGroup.label, short: o.formatGroup.short, joined: Boolean(o.joined) })),
      // Joined: any of its formats.
      joined: options.some((o) => o.joined),
      joinedFormats: options.filter((o) => o.joined).length,
      participants: options.reduce((sum, o) => sum + (o.participants || 0), 0),
    });
  }
  return out;
}
