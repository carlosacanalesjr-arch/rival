// Sport-based Home (app/components/HomeChallenges.js). No "use client": the admin route uses it too.
//
// Members pick a main sport and any extra sports (onboarding /select-sports and Settings). Home
// then only shows challenges from the categories their sports map to; the Challenges page still
// shows everything. The mapping below is the default: Admin > Challenges > Templates > "Home by
// sport" changes it (saved as challenge_templates key "home_sport_map",
// supabase/migrations/20270107000000_friends_feed_and_home_sports.sql).
//
// Where a member's sports are kept: profiles.sport_interests (main sport first, then the extras),
// mirrored in the account's user_metadata (primarySport, extraSports) because sport_interests
// saves have been unreliable (see the TODO in SettingsScreen.js).

export const HOME_SPORTS = ["HYROX", "DEKA", "Running", "Olympic Weightlifting", "Strength & Conditioning", "Pilates"];

// Challenge categories a sport can map to (CHALLENGE_CATEGORIES names, plus Pilates for when it
// gets challenges).
export const HOME_SPORT_CATEGORIES = ["Running", "HYROX", "DEKA", "Olympic Weightlifting", "Strength", "Pilates"];

export const DEFAULT_HOME_SPORT_MAP = {
  HYROX: ["HYROX", "Running", "Strength"],
  DEKA: ["DEKA", "Running", "Strength"],
  Running: ["Running", "Strength"],
  "Olympic Weightlifting": ["Olympic Weightlifting", "Strength"],
  "Strength & Conditioning": ["Strength", "Running"],
  Pilates: ["Pilates", "Strength"],
};

// Older answers that mean one of today's sports.
const ALIASES = { Weightlifting: "Olympic Weightlifting", "Strength and Conditioning": "Strength & Conditioning" };

export function normalizeSport(value) {
  const v = ALIASES[value] || value;
  return HOME_SPORTS.includes(v) ? v : null;
}

// What's saved → a complete map (every sport, only known categories, in HOME_SPORT_CATEGORIES order).
export function cleanHomeSportMap(raw) {
  const out = {};
  for (const sport of HOME_SPORTS) {
    const list = Array.isArray(raw?.[sport]) ? raw[sport] : DEFAULT_HOME_SPORT_MAP[sport];
    out[sport] = HOME_SPORT_CATEGORIES.filter((c) => list.includes(c));
  }
  return out;
}

const sportMap = cleanHomeSportMap(null);

// ChallengesContext.js applies the saved map when challenge data loads.
export function applyHomeSportMap(raw) {
  Object.assign(sportMap, cleanHomeSportMap(raw));
}

export const homeSportMap = () => sportMap;

// The categories Home shows for these sports.
export function homeCategories(sports) {
  const out = new Set();
  for (const s of sports) for (const c of sportMap[s] || []) out.add(c);
  return out;
}

// { main, extras } from what's saved. user_metadata wins (it's what Settings and onboarding write
// first); profiles.sport_interests is the fallback (older accounts).
export function readSports({ metadata, interests }) {
  const fromMeta = normalizeSport(metadata?.primarySport);
  const list = Array.isArray(interests) ? interests.map(normalizeSport).filter(Boolean) : [];
  const main = fromMeta || list[0] || null;
  const metaExtras = Array.isArray(metadata?.extraSports) ? metadata.extraSports.map(normalizeSport).filter(Boolean) : null;
  const extras = [...new Set((metaExtras ?? list).filter((s) => s !== main))];
  return { main, extras };
}

// profiles.sport_interests to save: main first, then extras, then any older answers kept as they
// were (CrossFit, Public Safety Prep…), so nothing the member picked before is lost.
export function interestsToSave(main, extras, previous = []) {
  const picked = [main, ...extras].filter(Boolean);
  const legacy = (previous || []).filter((s) => !normalizeSport(s));
  return [...new Set([...picked, ...legacy])];
}
