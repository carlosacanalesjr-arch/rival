// Anti-cheating rules for every challenge submission (results, logged runs/sessions, training
// logs). No "use client": the server (which enforces them) and the app share it.
//
// One-time code: when a member taps Submit or Log, the app asks for a random code (PROOF_CODE_MINUTES,
// one use). It's stored with the submission, and judges and the admin see it next to the proof.
//   video            the code is shown on a screen or said out loud in the video
//   display photo    a photo of a physical display (watch, treadmill, erg/bike monitor): the code
//                    is visible in the same photo (e.g. on their phone next to the display)
//   app screenshot   Strava, Garmin, Apple Fitness, …: no code, but the activity date (entered by
//                    the member, checked against the challenge window) is stored with it
// Every photo and video also goes through the duplicate check: the same file, or a near-identical
// picture, used anywhere before (any member, any challenge) is flagged into the admin flags queue
// (/admin/flags). Nothing is rejected automatically.

export const PROOF_CODE_MINUTES = 30;

export const PROOF_KINDS = {
  display: {
    label: "Display photo",
    hint: "A photo of a watch, treadmill or machine monitor. Your code has to be visible in the same photo (on your phone next to the display works).",
  },
  screenshot: {
    label: "App screenshot",
    hint: "A screenshot from Strava, Garmin, Apple Fitness or similar. No code needed, but it must show the activity date, inside the challenge dates.",
  },
};
export const isProofKind = (k) => Object.hasOwn(PROOF_KINDS, k);

// No proof at all (custom challenges that ask for none): no code, nothing to check.
export const needsProof = (challenge) => !(challenge?.custom && challenge.proofType === "none");

// No 0/O, 1/I/L: easy to read off a photo or video.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function makeProofCode(randomBytes) {
  return Array.from(randomBytes.slice(0, 4), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}
export const isProofCodeShape = (code) => typeof code === "string" && /^[A-HJKMNP-Z2-9]{4}$/.test(code);

// --- near-identical images --------------------------------------------------------------------

// Difference hashes are 64-bit, as 16 hex characters.
export const isDHash = (h) => typeof h === "string" && /^[0-9a-f]{16}$/.test(h);
export function hammingDistance(a, b) {
  let d = 0;
  for (let i = 0; i < 16; i += 4) {
    let x = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}
// At most this many bits apart counts as the same picture.
export const NEAR_DUPLICATE_BITS = 5;

// "2026-12-03" -> "Dec 3, 2026".
export function formatActivityDate(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || "";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
