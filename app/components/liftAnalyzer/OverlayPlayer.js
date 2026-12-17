"use client";

import { useEffect, useRef } from "react";
import { SKELETON } from "@/app/lib/liftAnalyzer/metrics";

// The lift video with the skeleton (the side facing the camera) and the bar path drawn on top,
// in step with playback. `overlay` comes from analyzeLift() (coordinates at overlay.width x
// overlay.height, the same picture as the video). onTime(t) reports the playing time.

function frameAt(frames, t) {
  // Frames are evenly spaced and sorted: binary search for the last frame at or before t.
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t + 1e-3) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function draw(canvas, overlay, t, colors) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  if (!overlay?.frames?.length) return;
  const k = cw / overlay.width;
  const P = (p) => [p.x * k, p.y * k];
  const i = frameAt(overlay.frames, t);
  const frame = overlay.frames[i];

  // Bar path so far.
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  let started = false;
  for (let j = 0; j <= i; j++) {
    const b = overlay.frames[j].bar;
    if (!b) continue;
    const [x, y] = P(b);
    if (started) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    started = true;
  }
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = colors.path;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Skeleton.
  const joints = frame.joints;
  if (joints) {
    for (const [a, b] of SKELETON) {
      if (!joints[a] || !joints[b]) continue;
      ctx.beginPath();
      ctx.moveTo(...P(joints[a]));
      ctx.lineTo(...P(joints[b]));
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    for (const p of Object.values(joints)) {
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(...P(p), 4, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.stroke();
    }
  }

  // The plate's centre now.
  if (frame.bar) {
    ctx.beginPath();
    ctx.arc(...P(frame.bar), 6, 0, Math.PI * 2);
    ctx.fillStyle = colors.path;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }
}

export default function OverlayPlayer({ src, overlay, onTime }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return undefined;
    const colors = { path: getComputedStyle(canvas).getPropertyValue("--viz-1").trim() || "#338ced" };
    let raf = 0;
    let vfc = 0;
    let stopped = false;

    const paint = () => {
      draw(canvas, overlay, video.currentTime, colors);
      onTime?.(video.currentTime);
    };
    const loop = () => {
      if (stopped) return;
      paint();
      if (video.paused || video.ended) return;
      if (video.requestVideoFrameCallback) vfc = video.requestVideoFrameCallback(loop);
      else raf = requestAnimationFrame(loop);
    };
    const onResize = () => paint();

    video.addEventListener("play", loop);
    video.addEventListener("seeked", paint);
    video.addEventListener("loadeddata", paint);
    video.addEventListener("timeupdate", paint);
    window.addEventListener("resize", onResize);
    paint();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      if (vfc && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(vfc);
      video.removeEventListener("play", loop);
      video.removeEventListener("seeked", paint);
      video.removeEventListener("loadeddata", paint);
      video.removeEventListener("timeupdate", paint);
      window.removeEventListener("resize", onResize);
    };
  }, [overlay, onTime, src]);

  const aspect = overlay?.width && overlay?.height ? `${overlay.width} / ${overlay.height}` : "16 / 9";

  return (
    <div className="relative w-full overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: aspect }}>
      {src ? (
        <video
          ref={videoRef}
          src={src}
          className="absolute inset-0 h-full w-full object-contain"
          controls
          playsInline
          muted
          preload="auto"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-white/70">
          The video wasn&apos;t saved with this lift.
        </div>
      )}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
    </div>
  );
}
