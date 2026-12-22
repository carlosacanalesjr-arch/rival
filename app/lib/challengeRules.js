// Competitive vs Personal: the one rule every built-in test (app/lib/testCatalog.js and the older
// test files) and the challenge builder (Admin > Challenges) go by. No "use client": the server and
// the app share it.
//
// A challenge is COMPETITIVE (points, a leaderboard, top-3 placement points, the top-3 review,
// disputes, attempts) only when its proof can be checked fairly:
//   - video   the whole effort fits a video of MAX_EFFORT_SECONDS or less (max reps in 30 s or
//             1 min, a lift). The video may run a little longer than the effort for the one-time
//             code and the equipment shot (VIDEO_EXTRA_SECONDS), never past MAX_VIDEO_SECONDS.
//   - monitor a machine with a monitor (rower, SkiErg, air bike), proven with a photo of the final
//             screen and a MONITOR_CLIP finish clip, however long the effort is.
//   - app     a GPS app screenshot or a treadmill photo (fastest 400 m, mile, 5K), under the same
//             screenshot rules as every photo result (app/lib/challengeProof.js).
// Anything that can run longer than that on video (holds, carries, sleds, unbroken sets) is
// PERSONAL: no points, no leaderboard, a badge only, a typed result and an optional photo.

export const MAX_EFFORT_SECONDS = 60;
export const VIDEO_EXTRA_SECONDS = 20;
// The longest video any competitive challenge takes (the upload limit is MAX_VIDEO_SECONDS in
// strengthChallenges.js; this is the rule's own cap on what a competitive test may ask for).
export const MAX_COMPETITIVE_VIDEO_SECONDS = MAX_EFFORT_SECONDS + VIDEO_EXTRA_SECONDS;
// Machine tests: the finish clip.
export const MONITOR_CLIP = { min: 15, max: 30 };
// Lifts (Olympic Weightlifting): plates, the lift(s), then the code, in one video of at most this.
export const LIFT_VIDEO_SECONDS = 60;

export const PROOF_KINDS = ["video", "monitor", "app", "lift"];

// "competitive" | "personal" for a test: `proof` (video | monitor | app | lift | none) and
// `effortSeconds` (how long the effort itself lasts; null when it has no fixed end).
export function competitionMode({ proof, effortSeconds = null }) {
  if (proof === "monitor" || proof === "app") return "competitive";
  if (proof === "lift") return "competitive";
  if (proof === "video") return Number.isFinite(effortSeconds) && effortSeconds > 0 && effortSeconds <= MAX_EFFORT_SECONDS ? "competitive" : "personal";
  return "personal";
}

export const isCompetitiveMode = (test) => competitionMode(test) === "competitive";

// The video limit for a competitive video test: the effort plus room for the code and equipment.
export const videoLimitFor = (effortSeconds) => Math.min(MAX_COMPETITIVE_VIDEO_SECONDS, Math.ceil(effortSeconds) + VIDEO_EXTRA_SECONDS);

// The challenge builder (Admin > Challenges): why a custom challenge can't be competitive, or null.
// `def`: { pointsEnabled, proofType: "photo" | "video" | "none", videoMaxSeconds }.
export function customCompetitionProblem(def) {
  if (!def?.pointsEnabled) return null;
  if (def.proofType === "none") return "Competitive challenges need proof (a photo or a video). Turn points off to make it personal.";
  if (def.proofType === "video" && Number(def.videoMaxSeconds) > MAX_COMPETITIVE_VIDEO_SECONDS) {
    return `Competitive video challenges must fit a video of ${MAX_COMPETITIVE_VIDEO_SECONDS} seconds or less (the effort ${MAX_EFFORT_SECONDS} seconds or less). Shorten it, or turn points off to make it personal.`;
  }
  return null;
}

export const PERSONAL_RULES = [
  "Personal challenge: no points and no leaderboard. You earn the badge.",
  "Type your result. A photo is optional.",
];
