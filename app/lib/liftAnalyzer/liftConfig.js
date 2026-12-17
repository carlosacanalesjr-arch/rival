// Lift analyzer settings, all in one place. No "use client": the server (AI coaching limits) and
// the app share it. The analysis itself runs on the member's phone (app/lib/liftAnalyzer/).

// ---------------------------------------------------------------------------------------------
// LAUNCH SWITCHES
// ---------------------------------------------------------------------------------------------
// false: members see the analyzer as Coming Soon. Trainer/admin accounts (app/lib/trainerAccess.js)
//        have full access, so you can try it first.
// true:  open to every signed-in member.
export const LIFT_ANALYZER_LAUNCHED = false;

// Phase 2, AI coaching tips (Claude). Same rule: false = trainer/admin only, true = every member
// who can open the analyzer. Also needs ANTHROPIC_API_KEY set in Vercel; without it the button
// says coaching isn't set up yet.
export const AI_COACHING_LAUNCHED = false;

// ---------------------------------------------------------------------------------------------
// VIDEO
// ---------------------------------------------------------------------------------------------
export const MAX_VIDEO_SECONDS = 30;
// Largest video file a member can pick at all (phones record big files; nothing is uploaded
// unless they save).
export const MAX_VIDEO_MB = 300;
// Largest video "Save to my lifts" uploads. A bigger one saves the numbers without the video.
// The storage bucket (supabase/migrations/20261229000000_lift_analyses.sql) has the same limit.
export const MAX_SAVED_VIDEO_MB = 50;

// Frames analyzed per second of video. Higher is more precise and slower.
export const ANALYSIS_FPS = 30;
// Frames are scaled down to this width for tracking and pose (keeps phones fast).
export const ANALYSIS_WIDTH = 480;

// ---------------------------------------------------------------------------------------------
// PLATE AND SCALE
// ---------------------------------------------------------------------------------------------
// Standard competition bumper plates are 45 cm across (members can change it for their plates).
export const DEFAULT_PLATE_DIAMETER_CM = 45;
export const MIN_PLATE_DIAMETER_CM = 15;
export const MAX_PLATE_DIAMETER_CM = 50;

// Plate tracking: how far (as a share of the plate's radius) the plate can move between two
// analyzed frames, and how closely a frame must match before the track counts as lost.
export const TRACK_SEARCH_RADIUS = 0.9;
export const TRACK_MIN_MATCH = 0.55; // 0..1 (normalized correlation)
// Share of frames that may be lost (filled in from neighbours) before results are flagged.
export const TRACK_MAX_LOST_SHARE = 0.15;

// ---------------------------------------------------------------------------------------------
// MEASUREMENTS
// ---------------------------------------------------------------------------------------------
// Bar positions are smoothed over this many seconds before speeds are worked out.
export const SMOOTHING_SECONDS = 0.1;
// The lift starts when the bar has risen this far off its starting height.
export const LIFTOFF_CM = 2;
// The pull's top (where the lifter drops under the bar) is the first high point at least this far
// above the start. Lower bumps (a wobble on the way up) don't count.
export const PULL_MIN_HEIGHT_CM = 25;
// The catch ends when the bar's speed stays under this for CATCH_STILL_SECONDS.
export const CATCH_STILL_SPEED_MS = 0.15;
export const CATCH_STILL_SECONDS = 0.2;
// Pose landmarks below this visibility are ignored (angles show as "—").
export const MIN_LANDMARK_VISIBILITY = 0.5;

// The pose model, loaded on the member's phone the first time they analyze a lift (about 9 MB).
// "lite" is faster and less precise; "full" is the default.
export const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task";
// Where the pose engine's own files are served from (copied into public/ at build time by
// scripts/copy-mediapipe-wasm.mjs).
export const POSE_WASM_PATH = "/mediapipe/wasm";

// ---------------------------------------------------------------------------------------------
// AI COACHING (phase 2)
// ---------------------------------------------------------------------------------------------
// AI analyses per member per calendar month (Central time, like the Shop). Each tap of "Get
// coaching tips" uses one; a request that fails doesn't.
export const AI_ANALYSES_PER_MONTH = 10;
// Trainer/admin accounts aren't limited.
export const AI_TRAINER_UNLIMITED = true;
export const AI_MODEL = "claude-opus-5-5";
// low | medium | high. How much the model thinks before writing the tips (more costs more).
export const AI_EFFORT = "low";
export const AI_MAX_TOKENS = 4000;
export const AI_TIPS_MIN = 2;
export const AI_TIPS_MAX = 4;

export const AI_DISCLAIMER = "Coaching guidance, not a replacement for a coach. Stop if you feel pain.";

// ---------------------------------------------------------------------------------------------
// WORDING
// ---------------------------------------------------------------------------------------------
export const LIFT_TYPES = [
  { id: "snatch", label: "Snatch" },
  { id: "clean_jerk", label: "Clean & jerk" },
];

export const FILMING_TIPS = [
  { title: "Film from the side", body: "Stand level with the bar, square to the lifter, so the plate faces the camera as a circle." },
  { title: "Whole body and bar in frame", body: "Leave room above the head for the catch and the jerk. Feet to overhead, the whole time." },
  { title: "Keep the phone still", body: "Use a tripod or lean it on something. Don't follow the lift: a moving camera breaks the numbers." },
  { title: "Good light", body: "Bright, even light on the lifter and plate. Avoid filming into a window." },
  { title: "Short clip", body: `Start a second before the lift and stop after the catch. ${MAX_VIDEO_SECONDS} seconds at most.` },
];

// ---------------------------------------------------------------------------------------------
// Helpers shared by the app and the server
// ---------------------------------------------------------------------------------------------
export const isTrainer = (user) => Boolean(user?.isTrainer);
export const canOpenLiftAnalyzer = (user) => Boolean(user) && (LIFT_ANALYZER_LAUNCHED || isTrainer(user));
export const canUseAiCoaching = (user) => canOpenLiftAnalyzer(user) && (AI_COACHING_LAUNCHED || isTrainer(user));
export const liftTypeLabel = (id) => LIFT_TYPES.find((t) => t.id === id)?.label || "Lift";
