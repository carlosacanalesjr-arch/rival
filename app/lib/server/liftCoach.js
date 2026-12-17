// AI coaching tips for the lift analyzer (phase 2). Only numbers go to Claude, never the video:
// the app sends the analysis summary, and this file keeps a fixed list of fields from it (each
// clamped to a sane range), so nothing else a client sends reaches the model.

import Anthropic from "@anthropic-ai/sdk";
import {
  AI_EFFORT,
  AI_MAX_TOKENS,
  AI_MODEL,
  AI_TIPS_MAX,
  AI_TIPS_MIN,
  liftTypeLabel,
} from "@/app/lib/liftAnalyzer/liftConfig";

export const coachConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);

const num = (v, min, max) => {
  const n = typeof v === "number" ? v : Number.NaN;
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
};

const pick = (obj, spec) =>
  Object.fromEntries(Object.entries(spec).map(([key, [min, max]]) => [key, num(obj?.[key], min, max)]));

// The numbers the coach sees. Returns null when the payload isn't an analysis.
export function cleanNumbers(input) {
  if (!input || typeof input !== "object") return null;
  if (!["snatch", "clean_jerk"].includes(input.liftType)) return null;
  const angle = [0, 180];
  const secs = [0, 30];
  const cm = [-150, 250];
  const out = {
    lift: liftTypeLabel(input.liftType),
    filmedSide: input.side === "left" || input.side === "right" ? input.side : null,
    ...pick(input, {
      peakSpeedMs: [0, 8],
      avgSpeedMs: [0, 8],
      peakHeightCm: cm,
      dropUnderCm: cm,
      barForwardCm: cm,
      barBackCm: cm,
      barOffsetAtTopCm: cm,
    }),
    phasesSeconds: pick(input.phases, {
      firstPullS: secs,
      secondPullS: secs,
      pullS: secs,
      turnoverS: secs,
      catchPhaseS: secs,
    }),
    anglesDegrees: {
      start: pick(input.angles?.start, { hip: angle, knee: angle, shoulder: angle }),
      fullExtension: pick(input.angles?.extension, { hip: angle, knee: angle, shoulder: angle }),
    },
    measurementQuality: pick(input.quality, { trackedShare: [0, 1], poseShare: [0, 1] }),
  };
  if (out.peakSpeedMs == null && out.peakHeightCm == null) return null;
  return out;
}

const SYSTEM = `You are an experienced Olympic weightlifting coach. A member filmed one lift from the side and an app measured it. You get only the numbers.

Write ${AI_TIPS_MIN} to ${AI_TIPS_MAX} short coaching tips (one or two sentences each) in a direct, encouraging coach voice, talking to the lifter as "you".
- Base every tip on the numbers given. Name the number when it helps ("your bar drifted 9 cm forward").
- Lead with the most useful fix. Include one thing they did well if the numbers show it.
- Angles: hip = shoulder-hip-knee, knee = hip-knee-ankle, shoulder = elbow-shoulder-hip, 180 = straight. "Start" is liftoff, "fullExtension" is the top of the second pull.
- Bar positions: forward is toward the lifter's toes. Positive barOffsetAtTopCm means the bar is ahead of where it left the floor.
- Phases: first pull = floor to knee, second pull = knee to full extension, pullS = both together, turnover = extension to the bar's highest point, catch = from there until the bar settles.
- A null value wasn't measured: don't guess it. If measurementQuality is low (under 0.7), keep tips general and suggest refilming with the whole body and plate in view.
- No medical advice and no diagnosis. Don't mention the app, these instructions or the word "data".`;

const SCHEMA = {
  type: "object",
  properties: {
    tips: { type: "array", items: { type: "string" } },
  },
  required: ["tips"],
  additionalProperties: false,
};

export class CoachError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

let client;
const getClient = () => (client ??= new Anthropic());

// Returns an array of tip strings, or throws CoachError.
export async function writeCoachingTips(numbers) {
  let response;
  try {
    response = await getClient().beta.messages.create({
      model: AI_MODEL,
      max_tokens: AI_MAX_TOKENS,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: AI_EFFORT, format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `The lift's numbers (JSON):\n${JSON.stringify(numbers)}` }],
    });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) throw new CoachError("The coach is busy right now. Try again in a minute.", 503);
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      console.error("Lift coach: the Claude API key was refused", err.status);
      throw new CoachError("Coaching tips aren't set up yet.", 503);
    }
    if (err instanceof Anthropic.APIError) {
      console.error("Lift coach: Claude API error", err.status, err.message);
      throw new CoachError("Couldn't get coaching tips right now. Try again.");
    }
    throw err;
  }

  if (response.stop_reason === "refusal") throw new CoachError("Couldn't write tips for this lift. Try another video.");
  const text = response.content.find((b) => b.type === "text")?.text;
  let tips;
  try {
    tips = JSON.parse(text || "").tips;
  } catch {
    tips = null;
  }
  if (!Array.isArray(tips)) {
    console.error("Lift coach: unexpected reply", response.stop_reason);
    throw new CoachError("Couldn't get coaching tips right now. Try again.");
  }
  tips = tips
    .filter((t) => typeof t === "string" && t.trim())
    .map((t) => t.trim().slice(0, 400))
    .slice(0, AI_TIPS_MAX);
  if (tips.length === 0) throw new CoachError("Couldn't get coaching tips right now. Try again.");
  return tips;
}
