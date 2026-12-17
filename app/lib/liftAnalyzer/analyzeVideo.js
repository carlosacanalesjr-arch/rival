"use client";

// Runs the lift analysis on the member's device: steps through the video frame by frame, finds the
// body with MediaPipe Pose and follows the plate, then hands everything to metrics.js. Nothing is
// uploaded. Settings: app/lib/liftAnalyzer/liftConfig.js.
import {
  ANALYSIS_FPS,
  ANALYSIS_WIDTH,
  MAX_VIDEO_MB,
  MAX_VIDEO_SECONDS,
  POSE_MODEL_URL,
  POSE_WASM_PATH,
} from "@/app/lib/liftAnalyzer/liftConfig";
import { computeLiftMetrics, fillGaps, pickSide, sideJoints } from "@/app/lib/liftAnalyzer/metrics";
import { createPlateTracker, detectPlate, toGray } from "@/app/lib/liftAnalyzer/plateTracker";

export class LiftAnalysisError extends Error {}

// --- video -------------------------------------------------------------------------------------

// Opens a picked file in a hidden <video>. Returns { video, url, duration, width, height }.
// The caller revokes `url` when done.
export async function openVideo(file) {
  if (!file?.type?.startsWith("video/")) throw new LiftAnalysisError("Pick a video file.");
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new LiftAnalysisError(`That video is too large. Keep it under ${MAX_VIDEO_MB} MB.`);
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new LiftAnalysisError("This phone can't open that video. Try recording it again."));
    });
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    URL.revokeObjectURL(url);
    throw new LiftAnalysisError("Couldn't read that video's length.");
  }
  if (duration > MAX_VIDEO_SECONDS + 0.5) {
    URL.revokeObjectURL(url);
    throw new LiftAnalysisError(`That clip is ${Math.round(duration)} seconds. Trim it to ${MAX_VIDEO_SECONDS} seconds or less.`);
  }
  return { video, url, duration, width: video.videoWidth, height: video.videoHeight };
}

export function analysisSize(video) {
  const w = Math.min(ANALYSIS_WIDTH, video.videoWidth || ANALYSIS_WIDTH);
  const h = Math.round((w * (video.videoHeight || w)) / (video.videoWidth || w));
  return { w, h };
}

function seek(video, t) {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener("seeked", done);
      // Some browsers report "seeked" a moment before the frame is ready to draw.
      if (typeof video.requestVideoFrameCallback === "function") {
        let settled = false;
        const finish = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        video.requestVideoFrameCallback(finish);
        setTimeout(finish, 120);
      } else {
        requestAnimationFrame(() => resolve());
      }
    };
    video.addEventListener("seeked", done);
    video.currentTime = t;
  });
}

// Draws the frame at time t into `canvas` (at analysis size) and returns its grayscale pixels.
export async function grabFrame(video, t, canvas) {
  const { w, h } = analysisSize(video);
  canvas.width = w;
  canvas.height = h;
  await seek(video, Math.min(t, Math.max(0, video.duration - 0.01)));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, w, h);
  return { gray: toGray(ctx.getImageData(0, 0, w, h).data, w, h), w, h };
}

// The plate (centre and radius) around a tap on the first frame, in pixels at analysis size. When
// no edge is found: the tap and a guessed size, which the member adjusts with the slider.
export function plateAt(gray, w, h, x, y) {
  return detectPlate(gray, w, h, x, y) ?? { x, y, r: Math.round(Math.min(w, h) * 0.08) };
}

// --- pose --------------------------------------------------------------------------------------

let landmarkerPromise = null;

// MediaPipe Pose, loaded once (the model is cached by the browser after the first time).
async function getPoseLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(POSE_WASM_PATH);
      const make = (delegate) =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
        });
      try {
        return await make("GPU");
      } catch {
        return await make("CPU");
      }
    })().catch((err) => {
      landmarkerPromise = null;
      throw err;
    });
  }
  return landmarkerPromise;
}

let lastTimestamp = 0;

// --- the whole analysis ------------------------------------------------------------------------

// plate: { x, y, r } in analysis pixels on the first frame. plateDiameterCm: the real size.
// onProgress({ stage: "model" | "frames", done, total }). signal: AbortSignal to cancel.
// Returns { result, overlay } where overlay has, per analyzed frame, the bar and the visible side's
// joints (pixels at overlay.width x overlay.height) for drawing on the video.
export async function analyzeLift({ video, plate, plateDiameterCm, liftType, onProgress, signal }) {
  onProgress?.({ stage: "model", done: 0, total: 1 });
  let landmarker = null;
  try {
    landmarker = await getPoseLandmarker();
  } catch (err) {
    console.error("Pose model didn't load", err);
    // Carry on without the body: the bar numbers still work.
  }

  const canvas = document.createElement("canvas");
  const step = 1 / ANALYSIS_FPS;
  const duration = video.duration;
  const total = Math.max(1, Math.floor(duration / step));
  const frames = [];
  let track = null;
  // MediaPipe wants each video timestamp later than the last one it saw (across analyses too).
  const timeBase = lastTimestamp + 1000;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new LiftAnalysisError("Cancelled.");
    const t = i * step;
    const { gray, w, h } = await grabFrame(video, t, canvas);
    let bar;
    if (!track) {
      track = createPlateTracker(gray, w, h, plate);
      bar = { x: plate.x, y: plate.y };
    } else {
      const hit = track(gray);
      bar = hit.lost ? null : { x: hit.x, y: hit.y };
    }
    let pose = null;
    if (landmarker) {
      try {
        lastTimestamp = timeBase + Math.round(t * 1000);
        const res = landmarker.detectForVideo(canvas, lastTimestamp);
        const lm = res?.landmarks?.[0];
        if (lm) pose = lm.map((p) => ({ x: p.x * w, y: p.y * h, visibility: p.visibility ?? 1 }));
      } catch (err) {
        console.error("Pose detection failed on a frame", err);
      }
    }
    frames.push({ t, bar, pose });
    onProgress?.({ stage: "frames", done: i + 1, total });
    // Let the page repaint (progress bar) every few frames.
    if (i % 5 === 4) await new Promise((r) => setTimeout(r, 0));
  }

  const cmPerPx = plateDiameterCm / (2 * plate.r);
  const result = computeLiftMetrics({ frames, cmPerPx, liftType });
  if (result.error) throw new LiftAnalysisError(result.error);

  return { result, overlay: buildOverlay(frames, analysisSize(video)) };
}

const r1 = (v) => Math.round(v * 10) / 10;

// What's drawn over the video: the bar (gaps filled in) and the visible side's joints per frame.
// Small enough to save with a lift.
function buildOverlay(frames, { w, h }) {
  const side = pickSide(frames.map((f) => f.pose));
  const xs = fillGaps(frames.map((f) => f.bar?.x ?? null));
  const ys = fillGaps(frames.map((f) => f.bar?.y ?? null));
  return {
    width: w,
    height: h,
    side,
    frames: frames.map((f, i) => {
      const joints = f.pose ? sideJoints(f.pose, side) : null;
      return {
        t: Math.round(f.t * 1000) / 1000,
        bar: xs[i] == null ? null : { x: r1(xs[i]), y: r1(ys[i]) },
        joints: joints
          ? Object.fromEntries(Object.entries(joints).map(([k, p]) => [k, p ? { x: r1(p.x), y: r1(p.y) } : null]))
          : null,
      };
    }),
  };
}
