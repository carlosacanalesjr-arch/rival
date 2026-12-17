// Turns a tracked lift (bar positions and body landmarks per frame) into the numbers the member
// sees: bar path, bar speed, phase timing and joint angles. Pure functions, no browser APIs.
// Every threshold is in app/lib/liftAnalyzer/liftConfig.js.
import {
  CATCH_STILL_SECONDS,
  CATCH_STILL_SPEED_MS,
  LIFTOFF_CM,
  MIN_LANDMARK_VISIBILITY,
  PULL_MIN_HEIGHT_CM,
  SMOOTHING_SECONDS,
  TRACK_MAX_LOST_SHARE,
} from "@/app/lib/liftAnalyzer/liftConfig";

// MediaPipe Pose landmark numbers, for one side of the body.
export const SIDE_LANDMARKS = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
};
// The skeleton drawn on the video (one side, from shoulder to toe).
export const SKELETON = [
  ["shoulder", "elbow"],
  ["elbow", "wrist"],
  ["shoulder", "hip"],
  ["hip", "knee"],
  ["knee", "ankle"],
  ["ankle", "heel"],
  ["heel", "toe"],
  ["ankle", "toe"],
];
const JOINTS = Object.keys(SIDE_LANDMARKS.left);

const round = (v, digits = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** digits) / 10 ** digits);

export function median(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

// Centered moving average; `window` is a number of samples (odd).
export function smooth(values, window) {
  const half = Math.max(0, Math.floor(window / 2));
  if (half === 0) return [...values];
  return values.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
      sum += values[j];
      n++;
    }
    return sum / n;
  });
}

// Derivative by central differences (per second).
export function derivative(values, times) {
  return values.map((_, i) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(values.length - 1, i + 1);
    const dt = times[b] - times[a];
    return dt > 0 ? (values[b] - values[a]) / dt : 0;
  });
}

// Fills nulls by linear interpolation between known neighbours (and the nearest one at the ends).
export function fillGaps(values) {
  const out = [...values];
  const known = out.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  if (!known.length) return out;
  for (let i = 0; i < out.length; i++) {
    if (out[i] != null) continue;
    const prev = [...known].reverse().find((k) => k < i);
    const next = known.find((k) => k > i);
    if (prev == null) out[i] = out[next];
    else if (next == null) out[i] = out[prev];
    else out[i] = out[prev] + ((out[next] - out[prev]) * (i - prev)) / (next - prev);
  }
  return out;
}

// Angle at b (degrees) between a-b and c-b.
export function angleAt(a, b, c) {
  if (!a || !b || !c) return null;
  const v1 = [a.x - b.x, a.y - b.y];
  const v2 = [c.x - b.x, c.y - b.y];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  if (!n) return null;
  const cos = Math.min(1, Math.max(-1, (v1[0] * v2[0] + v1[1] * v2[1]) / n));
  return (Math.acos(cos) * 180) / Math.PI;
}

// Which side of the body faces the camera: the one MediaPipe sees better over the whole clip.
export function pickSide(poses) {
  const score = (side) =>
    poses.reduce((sum, pose) => sum + (pose ? JOINTS.reduce((s, j) => s + (pose[SIDE_LANDMARKS[side][j]]?.visibility || 0), 0) : 0), 0);
  return score("right") > score("left") ? "right" : "left";
}

// One side's joints in a frame, or nulls where MediaPipe wasn't sure.
export function sideJoints(pose, side) {
  const out = {};
  for (const j of JOINTS) {
    const p = pose?.[SIDE_LANDMARKS[side][j]];
    out[j] = p && (p.visibility ?? 1) >= MIN_LANDMARK_VISIBILITY ? { x: p.x, y: p.y } : null;
  }
  return out;
}

function jointAngles(joints) {
  return {
    hip: angleAt(joints.shoulder, joints.hip, joints.knee),
    knee: angleAt(joints.hip, joints.knee, joints.ankle),
    shoulder: angleAt(joints.elbow, joints.shoulder, joints.hip),
  };
}

// Average of a joint angle over a few frames around `index` (steadier than one frame).
function anglesAround(jointsByFrame, index, spread = 1) {
  const pick = (key) => {
    const vals = [];
    for (let i = index - spread; i <= index + spread; i++) {
      const v = jointsByFrame[i] ? jointAngles(jointsByFrame[i])[key] : null;
      if (v != null) vals.push(v);
    }
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  return { hip: round(pick("hip"), 0), knee: round(pick("knee"), 0), shoulder: round(pick("shoulder"), 0) };
}

// The main calculation.
//   frames: [{ t (s), bar: { x, y } | null (pixels, null = lost), pose: landmarks in pixels | null }]
//   cmPerPx: from the plate (its diameter in cm / its diameter in pixels)
//   liftType: "snatch" | "clean_jerk"
// Returns the result, or { error } when the lift can't be measured.
export function computeLiftMetrics({ frames, cmPerPx, liftType }) {
  const n = frames.length;
  if (n < 10 || !(cmPerPx > 0)) return { error: "The clip is too short to measure." };
  const t = frames.map((f) => f.t);
  const dt = (t[n - 1] - t[0]) / (n - 1);
  const fps = dt > 0 ? 1 / dt : 30;
  const warnings = [];

  const lost = frames.filter((f) => !f.bar).length;
  const trackedShare = 1 - lost / n;
  if (lost === n) return { error: "Couldn't follow the plate. Tap its center again, or film with better light." };
  if (lost / n > TRACK_MAX_LOST_SHARE) warnings.push("The plate was hard to follow in parts of the clip, so some numbers may be off.");

  // Body: which side faces the camera, and which way the lifter faces (toes ahead of heels).
  const poses = frames.map((f) => f.pose);
  const poseShare = poses.filter(Boolean).length / n;
  const side = pickSide(poses);
  const jointsByFrame = poses.map((p) => (p ? sideJoints(p, side) : null));
  const facing = Math.sign(
    median(jointsByFrame.map((j) => (j?.toe && j?.heel ? j.toe.x - j.heel.x : null)).filter((v) => v != null)) || 1
  );
  if (poseShare < 0.5) warnings.push("The body was hard to see, so phase timing and angles may be missing. Keep the whole body in frame.");

  // Bar path in cm: x forward (the way the lifter faces), y up, from where the bar starts.
  const xs = fillGaps(frames.map((f) => f.bar?.x ?? null));
  const ys = fillGaps(frames.map((f) => f.bar?.y ?? null));
  const win = Math.max(1, Math.round(SMOOTHING_SECONDS * fps)) | 1;
  const startCount = Math.max(1, Math.round(0.2 * fps));
  const x0 = median(xs.slice(0, startCount));
  const y0 = median(ys.slice(0, startCount));
  const X = smooth(xs.map((x) => (x - x0) * cmPerPx * facing), win);
  const Y = smooth(ys.map((y) => (y0 - y) * cmPerPx), win);
  const vy = derivative(Y, t).map((v) => v / 100); // m/s
  const vx = derivative(X, t).map((v) => v / 100);
  const speed = vy.map((v, i) => Math.hypot(v, vx[i]));

  // Liftoff: the bar rises LIFTOFF_CM above where it rested.
  const base = median(Y.slice(0, startCount));
  const liftoff = Y.findIndex((y) => y - base > LIFTOFF_CM);
  if (liftoff < 0) return { error: "The bar didn't move. Check the video shows the lift and the plate you tapped." };
  const startIdx = Math.max(0, liftoff - 1);

  // Top of the pull: the first high point PULL_MIN_HEIGHT_CM above the start (later, higher points
  // are standing up out of the catch or the jerk).
  let peak = -1;
  for (let i = liftoff; i < n - 1; i++) {
    if (Y[i] - base >= PULL_MIN_HEIGHT_CM && vy[i] > 0 && vy[i + 1] <= 0) {
      peak = i;
      break;
    }
  }
  if (peak < 0) {
    // Never came back down in the clip: use the highest point.
    peak = Y.indexOf(Math.max(...Y.slice(liftoff)));
    if (Y[peak] - base < PULL_MIN_HEIGHT_CM) return { error: "The bar didn't go high enough to measure a pull. Is the whole lift in the clip?" };
    warnings.push("The clip ends before the catch.");
  }

  // Catch: after the top, the bar comes down onto the lifter and stops (speed under
  // CATCH_STILL_SPEED_MS for CATCH_STILL_SECONDS).
  const stillFrames = Math.max(2, Math.round(CATCH_STILL_SECONDS * fps));
  let catchEnd = -1;
  for (let i = peak + 1; i + stillFrames <= n; i++) {
    let still = true;
    for (let k = i; k < i + stillFrames; k++) if (speed[k] > CATCH_STILL_SPEED_MS) still = false;
    if (still) {
      catchEnd = i;
      break;
    }
  }
  if (catchEnd < 0) warnings.push("Couldn't find where the catch settles. Let the clip run a second past the catch.");

  // Knee height: the bar passes the knee, ending the first pull.
  let kneePass = -1;
  for (let i = liftoff; i <= peak; i++) {
    const knee = jointsByFrame[i]?.knee;
    if (knee && ys[i] <= knee.y) {
      kneePass = i;
      break;
    }
  }

  // Full extension: hips most open between the knee and the top of the pull (or, without the
  // body, the moment of top bar speed).
  let extension = -1;
  let bestHip = -1;
  for (let i = Math.max(kneePass, liftoff); i <= peak; i++) {
    const hip = jointsByFrame[i] ? jointAngles(jointsByFrame[i]).hip : null;
    if (hip != null && hip > bestHip) {
      bestHip = hip;
      extension = i;
    }
  }
  let peakSpeedIdx = liftoff;
  for (let i = liftoff; i <= peak; i++) if (vy[i] > vy[peakSpeedIdx]) peakSpeedIdx = i;
  if (extension < 0) extension = peakSpeedIdx;
  if (kneePass < 0) warnings.push("Couldn't see the knees, so the first and second pull aren't split.");

  const time = (i) => (i >= 0 ? round(t[i] - t[startIdx], 2) : null);
  const span = (a, b) => (a >= 0 && b >= 0 && b >= a ? round(t[b] - t[a], 2) : null);

  const pullXs = X.slice(liftoff, peak + 1);
  const result = {
    liftType,
    fps: round(fps, 0),
    durationS: round(t[n - 1] - t[0], 1),
    cmPerPx: round(cmPerPx, 4),
    side,
    peakSpeedMs: round(vy[peakSpeedIdx], 2),
    avgSpeedMs: round((Y[peak] - Y[liftoff]) / 100 / Math.max(1e-6, t[peak] - t[liftoff]), 2),
    peakHeightCm: round(Y[peak] - base, 0),
    dropUnderCm: catchEnd >= 0 ? round(Y[peak] - Math.min(...Y.slice(peak, catchEnd + 1)), 0) : null,
    // How far the bar moved forward (+) and back (-) during the pull, from where it started.
    barForwardCm: round(Math.max(0, ...pullXs), 0),
    barBackCm: round(Math.min(0, ...pullXs), 0),
    // Horizontal position at the top of the pull, compared with liftoff (+ forward).
    barOffsetAtTopCm: round(X[peak] - X[liftoff], 0),
    phases: {
      liftoffS: time(liftoff),
      kneeS: time(kneePass),
      extensionS: time(extension),
      topS: time(peak),
      catchS: time(catchEnd),
      firstPullS: span(liftoff, kneePass),
      secondPullS: kneePass >= 0 ? span(kneePass, extension) : null,
      // Floor to full extension (first + second pull), also there when the knees weren't seen.
      pullS: span(liftoff, extension),
      turnoverS: span(extension, peak),
      catchPhaseS: span(peak, catchEnd),
    },
    angles: {
      start: anglesAround(jointsByFrame, liftoff),
      extension: anglesAround(jointsByFrame, extension),
    },
    quality: { trackedShare: round(trackedShare, 2), poseShare: round(poseShare, 2) },
    warnings,
    // For the chart and the overlay: every frame from just before liftoff, in cm and seconds.
    series: t.map((ti, i) => ({ t: round(ti, 3), x: round(X[i], 1), y: round(Y[i] - base, 1), vy: round(vy[i], 2) })),
    marks: { liftoff, knee: kneePass, extension, top: peak, catch: catchEnd, start: startIdx },
  };
  return result;
}

// Only the numbers (no video, no frames) - what's saved with a lift and what the AI coach sees.
export function summaryNumbers(result) {
  if (!result || result.error) return null;
  const { series, marks, ...rest } = result;
  return rest;
}
