// Formats: one challenge per movement with selectable formats ("RAM Burpees" → 30 seconds | 1 minute).
// No "use client": the server and the app share it.
//
// Each format is still its own challenge underneath (its own id, so its own leaderboard, points,
// attempts, review and disputes; members join any or all of them). What makes them one challenge
// is `formatGroup` on each:
//   { key: "<base>-<YYYY-MM>", base, name, label, short, order }
//     base   the movement, without the month ("deka-ram-burpees"): what the admin's format
//            switches are saved under
//     name   what the movement is called on its card ("RAM Burpees · January")
//     label  the format ("30 seconds"); `short` for chips ("30s"); `order` sorts them, easiest or
//            shortest first
// Lists show one entry per movement (collapseFormats, with every format as `formatOptions`), and
// the challenge page shows a format picker over the siblings.
//
// Formats can be switched off in Admin > Challenges > Templates (saved in challenge_templates
// "challenge_tests" as { formatsOff: { <base>: ["<format key>", ...] } }; migration
// 20270109000000_challenge_tests.sql). An off format isn't listed or joinable; members already in it
// keep it.
//
// No imports: the test files (strengthChallenges.js, dekaTests.js, …) use it, and lists group
// with collapseFormats in challengeLayout.js.

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (yyyyMm) => MONTH_NAMES[Number(String(yyyyMm).slice(5, 7)) - 1] || "";

// 30 -> "30 seconds" / "30s"; 60 -> "1 minute" / "1 min"; 90 -> "90 seconds" / "90s".
export const secondsLabel = (s) => (s === 60 ? "1 minute" : s % 60 === 0 && s > 60 ? `${s / 60} minutes` : `${s} seconds`);
export const secondsShort = (s) => (s === 60 ? "1 min" : s % 60 === 0 && s > 60 ? `${s / 60} min` : `${s}s`);
// 500 -> "500m"; 1000 -> "1,000m"; 5000 -> "5,000m".
export const metersLabel = (m) => `${Number(m).toLocaleString("en-US")}m`;

// The formatGroup for a format of a movement in a month.
export function formatGroupFor({ base, name, month, formatKey, label, short, order }) {
  return { key: `${base}-${month}`, base, name: `${name} · ${monthName(month)}`, movementName: name, formatKey, label, short: short || label, order };
}

// --- admin switches ---------------------------------------------------------------------------
const settings = { formatsOff: {} };

export function cleanFormatsOff(raw) {
  const out = {};
  for (const [base, keys] of Object.entries(raw && typeof raw === "object" ? raw : {})) {
    if (!/^[a-z0-9-]{1,80}$/.test(base) || !Array.isArray(keys)) continue;
    const clean = [...new Set(keys.filter((k) => typeof k === "string" && /^[a-z0-9-]{1,40}$/.test(k)))].slice(0, 20);
    if (clean.length) out[base] = clean;
  }
  return out;
}

export function applyFormatsOff(raw) {
  settings.formatsOff = cleanFormatsOff(raw);
}

export const formatsOff = () => settings.formatsOff;

// Switched off by the admin (members already in it keep it).
export const isFormatOff = (c) => Boolean(c?.formatGroup && settings.formatsOff[c.formatGroup.base]?.includes(c.formatGroup.formatKey));

// --- lists ------------------------------------------------------------------------------------
export const formatKeyOf = (c) => c?.formatGroup?.key || null;

// The formats of `c`'s movement in `list` (itself included), in format order.
export function formatSiblings(c, list) {
  const key = formatKeyOf(c);
  if (!key) return [c];
  return list.filter((x) => formatKeyOf(x) === key).sort((a, b) => a.formatGroup.order - b.formatGroup.order);
}
