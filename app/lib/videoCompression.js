"use client";

// Shrinks a challenge video in the browser before it's uploaded: about 720p (the shorter side is
// at most 720 px, so phone videos in portrait stay portrait) at a bitrate that keeps reps and the
// one-time code readable, with the sound kept (members may say the code out loud).
//
// Uses mediabunny (WebCodecs), loaded only when a video is uploaded. If the browser can't do it,
// the conversion fails or is too slow, the sound would be lost, or the result isn't smaller, the
// original file is uploaded instead: compression never blocks a submission.

const TARGET_SHORT_SIDE = 720;
const VIDEO_BITRATE = 2_500_000; // ~2.5 Mbps: about 11 MB for a 35-second video
const AUDIO_BITRATE = 96_000;
const TIME_LIMIT_MS = 120_000;
// Smaller than this already: not worth re-encoding (a 720p clip at a sensible bitrate).
const SKIP_BELOW_BYTES = 4 * 1024 * 1024;

// Whether this browser can try (WebCodecs is there). Cheap and synchronous: used to let members
// pick a bigger original than the upload limit, since it'll be compressed first.
export function canCompressVideo() {
  return typeof window !== "undefined" && typeof window.VideoEncoder === "function" && typeof window.VideoDecoder === "function";
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// Returns { file, compressed: boolean }. `onProgress(0..1)` is called while it runs.
export async function compressChallengeVideo(file, { onProgress } = {}) {
  if (!canCompressVideo() || !file || file.size < SKIP_BELOW_BYTES) return { file, compressed: false };
  let conversion;
  let timer;
  try {
    const { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, Quality } = await import("mediabunny");
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) return { file, compressed: false };
    const hasAudio = Boolean(await input.getPrimaryAudioTrack());

    const w = videoTrack.displayWidth;
    const h = videoTrack.displayHeight;
    const short = Math.min(w, h);
    const scale = short > TARGET_SHORT_SIDE ? TARGET_SHORT_SIDE / short : 1;
    const size = scale < 1 ? (w <= h ? { width: even(w * scale) } : { height: even(h * scale) }) : {};

    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
    conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      showWarnings: false,
      video: { ...size, codec: "avc", quality: new Quality({ bitrate: VIDEO_BITRATE }), keyFrameInterval: 2 },
      audio: { codec: "aac", quality: new Quality({ bitrate: AUDIO_BITRATE }) },
    });
    const usedVideo = conversion.utilizedTracks.some((t) => t.type === "video");
    const usedAudio = conversion.utilizedTracks.some((t) => t.type === "audio");
    if (!conversion.isValid || !usedVideo || (hasAudio && !usedAudio)) return { file, compressed: false };

    if (onProgress) conversion.onProgress = (p) => onProgress(Math.max(0, Math.min(1, p)));
    timer = setTimeout(() => conversion.cancel().catch(() => {}), TIME_LIMIT_MS);
    await conversion.execute();
    clearTimeout(timer);

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength >= file.size * 0.9) return { file, compressed: false };
    const name = file.name ? file.name.replace(/\.[^.]+$/, "") + ".mp4" : "video.mp4";
    return { file: new File([buffer], name, { type: "video/mp4" }), compressed: true };
  } catch (err) {
    clearTimeout(timer);
    console.warn("Video compression skipped:", err?.message || err);
    return { file, compressed: false };
  }
}
