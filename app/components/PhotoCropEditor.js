"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_CROP,
  MAX_ZOOM,
  clampCrop,
  loadImage,
  previewImageStyle,
  readCrop,
  renderCrop,
  shrinkOriginal,
} from "@/app/lib/imageCrop";

// Full-screen crop and position editor, shown before an image is saved and reopened later to
// change the crop without uploading again. Drag to move; pinch, scroll or the slider to zoom.
// Works with touch, mouse and keyboard (arrows move, + and − zoom).
//
//   source        a File (just chosen) or the URL of a saved original
//   initialCrop   a saved crop ({ x, y, zoom }, see app/lib/imageCrop.js), or nothing to start centred
//   aspect        width / height of the spot
//   shape         "rect" | "rounded" | "circle" | "diamond": the outline shown while cropping
//   outputWidth   pixel width of the saved image (height follows the aspect)
//   previews      optional ({ cropBox }) => JSX for live previews; cropBox("h-8 w-8 rounded-full")
//                 draws the current crop in a box of the spot's aspect
//   onSave        async ({ blob, crop, original }) => void. `original` is a smaller JPEG of a newly
//                 chosen file, to keep for re-cropping; null when re-cropping a saved original.
//                 Throw to show an error and stay open.
//   onCancel      () => void
//   onChooseNew   optional: shows "Choose another image" (the caller opens its file picker and
//                 reopens the editor on the new file)

const STEP = 0.02; // arrow-key move, as a fraction of the crop
const ZOOM_STEP = 0.1;

function Mask({ width, height, frame, shape }) {
  const { left, top, w, h } = frame;
  let hole;
  if (shape === "circle") {
    const rx = w / 2;
    const ry = h / 2;
    const cx = left + rx;
    const cy = top + ry;
    hole = `M ${cx - rx} ${cy} a ${rx} ${ry} 0 1 0 ${w} 0 a ${rx} ${ry} 0 1 0 ${-w} 0 Z`;
  } else if (shape === "diamond") {
    hole = `M ${left + w / 2} ${top} L ${left + w} ${top + h / 2} L ${left + w / 2} ${top + h} L ${left} ${top + h / 2} Z`;
  } else {
    const r = shape === "rounded" ? Math.min(16, w / 8) : 0;
    hole = `M ${left + r} ${top} H ${left + w - r} Q ${left + w} ${top} ${left + w} ${top + r} V ${top + h - r} Q ${left + w} ${top + h} ${left + w - r} ${top + h} H ${left + r} Q ${left} ${top + h} ${left} ${top + h - r} V ${top + r} Q ${left} ${top} ${left + r} ${top} Z`;
  }
  return (
    <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden>
      <path d={`M 0 0 H ${width} V ${height} H 0 Z ${hole}`} fillRule="evenodd" fill="rgba(0,0,0,0.62)" />
      <path d={hole} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.5" />
    </svg>
  );
}

export default function PhotoCropEditor({
  source,
  initialCrop,
  aspect = 1,
  shape = "rect",
  outputWidth = 1200,
  title = "Adjust photo",
  previews,
  onSave,
  onCancel,
  onChooseNew,
}) {
  const stageRef = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const [loaded, setLoaded] = useState(null); // { img, natural, src, objectUrl }
  const [loadError, setLoadError] = useState(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [crop, setCropState] = useState(DEFAULT_CROP);
  const cropRef = useRef(DEFAULT_CROP);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const natural = loaded?.natural;
  const setCrop = useCallback(
    (next) => {
      if (!natural) return;
      const value = clampCrop(natural, aspect, typeof next === "function" ? next(cropRef.current) : next);
      cropRef.current = value;
      setCropState(value);
    },
    [natural, aspect]
  );

  // Load the image.
  useEffect(() => {
    let cancelled = false;
    let objectUrl = null;
    loadImage(source)
      .then((result) => {
        objectUrl = result.objectUrl;
        if (cancelled) return;
        const start = clampCrop(result.natural, aspect, readCrop(initialCrop) || DEFAULT_CROP);
        cropRef.current = start;
        setCropState(start);
        setLoaded(result);
      })
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // Only when the image itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  // Stage size.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Escape cancels; the page behind doesn't scroll while open.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) onCancel();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onCancel, saving]);

  // The crop frame: as large as fits, with room around it.
  const pad = 24;
  let fw = Math.max(0, Math.min(stage.w - pad * 2, 560));
  let fh = fw / aspect;
  const maxH = Math.max(0, stage.h - pad * 2);
  if (fh > maxH) {
    fh = maxH;
    fw = fh * aspect;
  }
  const frame = { left: (stage.w - fw) / 2, top: (stage.h - fh) / 2, w: fw, h: fh };
  const scale = natural && fw ? Math.max(fw / natural.w, fh / natural.h) * crop.zoom : 1;

  // Moves the image by (dx, dy) screen pixels.
  const pan = useCallback(
    (dx, dy) => {
      if (!natural) return;
      setCrop((c) => {
        const s = Math.max(fw / natural.w, fh / natural.h) * c.zoom;
        return { ...c, x: c.x - dx / (natural.w * s), y: c.y - dy / (natural.h * s) };
      });
    },
    [natural, fw, fh, setCrop]
  );

  // Zooms to `zoom`, keeping the image point under (px, py) (screen px from the frame centre) still.
  const zoomAt = useCallback(
    (zoom, px = 0, py = 0) => {
      if (!natural) return;
      setCrop((c) => {
        const base = Math.max(fw / natural.w, fh / natural.h);
        const z = Math.min(Math.max(zoom, 1), MAX_ZOOM);
        const s0 = base * c.zoom;
        const s1 = base * z;
        const ix = c.x * natural.w + px / s0;
        const iy = c.y * natural.h + py / s0;
        return { zoom: z, x: (ix - px / s1) / natural.w, y: (iy - py / s1) / natural.h };
      });
    },
    [natural, fw, fh, setCrop]
  );

  const fromCentre = (clientX, clientY) => {
    const rect = stageRef.current.getBoundingClientRect();
    return { px: clientX - rect.left - stage.w / 2, py: clientY - rect.top - stage.h / 2 };
  };

  const onPointerDown = (e) => {
    if (!natural || saving) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = null;
  };

  const onPointerMove = (e) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 1) {
      pan(e.clientX - prev.x, e.clientY - prev.y);
      return;
    }
    // Pinch: zoom by the change in finger distance, around the point between the fingers, and
    // follow that point as it moves.
    const [a, b] = pts;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const last = gesture.current;
    if (last && last.dist > 0) {
      const { px, py } = fromCentre(mid.x, mid.y);
      zoomAt(cropRef.current.zoom * (dist / last.dist), px, py);
      pan(mid.x - last.mid.x, mid.y - last.mid.y);
    }
    gesture.current = { dist, mid };
  };

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    gesture.current = null;
  };

  // Mouse wheel / trackpad zoom (a non-passive listener, so the page doesn't scroll instead).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (!natural) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left - rect.width / 2;
      const py = e.clientY - rect.top - rect.height / 2;
      zoomAt(cropRef.current.zoom * Math.exp(-e.deltaY * 0.0015), px, py);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [natural, zoomAt]);

  const onKeyDown = (e) => {
    if (!natural) return;
    const moveX = fw * STEP;
    const moveY = fh * STEP;
    const actions = {
      ArrowLeft: () => pan(moveX, 0),
      ArrowRight: () => pan(-moveX, 0),
      ArrowUp: () => pan(0, moveY),
      ArrowDown: () => pan(0, -moveY),
      "+": () => zoomAt(cropRef.current.zoom + ZOOM_STEP),
      "=": () => zoomAt(cropRef.current.zoom + ZOOM_STEP),
      "-": () => zoomAt(cropRef.current.zoom - ZOOM_STEP),
    };
    if (actions[e.key]) {
      e.preventDefault();
      actions[e.key]();
    }
  };

  const save = async () => {
    if (!loaded || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const finalCrop = cropRef.current;
      const blob = await renderCrop(loaded.img, natural, aspect, finalCrop, outputWidth);
      const original = typeof source === "string" ? null : await shrinkOriginal(loaded.img, natural);
      await onSave({ blob, crop: finalCrop, original });
    } catch (err) {
      console.error("Saving the cropped image failed", err);
      setSaveError(err?.message && err.name !== "TypeError" ? err.message : "Couldn't save the image. Please try again.");
      setSaving(false);
    }
  };

  // A box of the spot's shape showing the current crop, at any size (for previews).
  const cropBox = (className = "") =>
    natural ? (
      <span className={`relative block overflow-hidden bg-surface-raised ${className}`} style={{ aspectRatio: `${aspect}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- live crop preview */}
        <img src={loaded.src} alt="" draggable={false} style={previewImageStyle(natural, aspect, crop)} />
      </span>
    ) : null;

  const imgStyle =
    natural && fw
      ? {
          position: "absolute",
          maxWidth: "none",
          width: natural.w * scale,
          height: natural.h * scale,
          left: frame.left + fw / 2 - crop.x * natural.w * scale,
          top: frame.top + fh / 2 - crop.y * natural.h * scale,
        }
      : { opacity: 0 };

  // Rendered at the end of <body> so it's above everything, and its events don't reach the card,
  // link or clipped container the image sits in.
  const stop = (e) => e.stopPropagation();
  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={stop}
      onPointerDown={stop}
      onKeyDown={stop}
      className="fixed inset-0 z-[200] flex flex-col bg-black text-white"
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <h2 className="text-base font-extrabold">{title}</h2>
        <p className="hidden text-[11px] text-white/60 sm:block">Drag to move · scroll or pinch to zoom</p>
      </div>

      <div
        ref={stageRef}
        tabIndex={0}
        aria-label="Crop area. Drag to move the photo; arrow keys move it, plus and minus zoom."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        className="relative min-h-0 flex-1 cursor-grab touch-none select-none overflow-hidden outline-none active:cursor-grabbing"
      >
        {loaded && (
          // eslint-disable-next-line @next/next/no-img-element -- the image being cropped
          <img src={loaded.src} alt="" draggable={false} className="pointer-events-none select-none" style={imgStyle} />
        )}
        {fw > 0 && <Mask width={stage.w} height={stage.h} frame={frame} shape={shape} />}
        {!loaded && !loadError && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/70">Loading…</p>}
        {loadError && <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-rival-red">{loadError}</p>}
      </div>

      <div className="mx-auto w-full max-w-xl space-y-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => zoomAt(crop.zoom - 0.25)}
            disabled={!natural || crop.zoom <= 1}
            aria-label="Zoom out"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-lg font-bold disabled:opacity-30"
          >
            −
          </button>
          <input
            type="range"
            min="1"
            max={MAX_ZOOM}
            step="0.01"
            value={crop.zoom}
            disabled={!natural}
            onChange={(e) => zoomAt(Number(e.target.value))}
            aria-label="Zoom"
            className="min-w-0 flex-1 accent-rival-red"
          />
          <button
            type="button"
            onClick={() => zoomAt(crop.zoom + 0.25)}
            disabled={!natural || crop.zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-lg font-bold disabled:opacity-30"
          >
            +
          </button>
          {onChooseNew && (
            <button
              type="button"
              onClick={onChooseNew}
              disabled={saving}
              className="shrink-0 text-xs font-semibold text-white/70 hover:text-white disabled:opacity-30"
            >
              New image
            </button>
          )}
          <button
            type="button"
            onClick={() => setCrop(DEFAULT_CROP)}
            disabled={!natural}
            className="shrink-0 text-xs font-semibold text-white/70 hover:text-white disabled:opacity-30"
          >
            Reset
          </button>
        </div>

        {previews && natural && <div className="rounded-2xl bg-white/5 p-3">{previews({ cropBox })}</div>}

        {saveError && (
          <p role="alert" className="text-sm text-rival-red">
            {saveError}
          </p>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="min-h-12 flex-1 rounded-full border border-white/25 text-sm font-bold text-white disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!natural || saving}
            className="min-h-12 flex-1 rounded-full bg-rival-red text-sm font-bold text-white disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document === "undefined" ? null : createPortal(content, document.body);
}
