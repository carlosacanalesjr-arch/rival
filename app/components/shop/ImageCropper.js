"use client";

import { useEffect, useRef, useState } from "react";

const MAX_ZOOM = 3;

// Pick an image, see exactly how it will be cropped, drag to reposition and zoom, then get a JPEG
// at exactly outputWidth x outputHeight. Used for ad banners (1200x400) and product photos.
//   onCropped(blob, previewUrl)  called with the finished image
export default function ImageCropper({ outputWidth, outputHeight, onCropped, label = "Image" }) {
  const aspect = outputWidth / outputHeight;
  const frameRef = useRef(null);
  const imgRef = useRef(null);
  const drag = useRef(null);
  const [src, setSrc] = useState(null);
  const [natural, setNatural] = useState(null); // { w, h }
  const [frameW, setFrameW] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [error, setError] = useState(null);

  const frameH = frameW / aspect;
  const baseScale = natural && frameW ? Math.max(frameW / natural.w, frameH / natural.h) : 1;
  const scale = baseScale * zoom;
  const dispW = natural ? natural.w * scale : 0;
  const dispH = natural ? natural.h * scale : 0;

  const clamp = (o, w = dispW, h = dispH) => ({
    x: Math.min(0, Math.max(frameW - w, o.x)),
    y: Math.min(0, Math.max(frameH - h, o.y)),
  });

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setFrameW(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [src]);

  useEffect(() => () => src && URL.revokeObjectURL(src), [src]);

  const pickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Use a JPG, PNG, or WebP image.");
      return;
    }
    setError(null);
    setNatural(null);
    setZoom(1);
    setSrc(URL.createObjectURL(file));
  };

  const onLoad = (e) => {
    const w = e.currentTarget.naturalWidth;
    const h = e.currentTarget.naturalHeight;
    setNatural({ w, h });
    // Start centred.
    const fw = frameRef.current?.clientWidth || 0;
    const fh = fw / aspect;
    const s = Math.max(fw / w, fh / h);
    setOffset({ x: (fw - w * s) / 2, y: (fh - h * s) / 2 });
  };

  const changeZoom = (next) => {
    // Zoom around the frame's centre.
    const nextScale = baseScale * next;
    const cx = (frameW / 2 - offset.x) / scale;
    const cy = (frameH / 2 - offset.y) / scale;
    const o = { x: frameW / 2 - cx * nextScale, y: frameH / 2 - cy * nextScale };
    setZoom(next);
    setOffset(clamp(o, natural.w * nextScale, natural.h * nextScale));
  };

  const onPointerDown = (e) => {
    if (!natural) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: offset };
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const { x, y, start } = drag.current;
    setOffset(clamp({ x: start.x + e.clientX - x, y: start.y + e.clientY - y }));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const applyCrop = () => {
    const canvas = document.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(imgRef.current, -offset.x / scale, -offset.y / scale, frameW / scale, frameH / scale, 0, 0, outputWidth, outputHeight);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError("We couldn't crop that image. Try another one.");
          return;
        }
        onCropped(blob, URL.createObjectURL(blob));
        setSrc(null);
        setNatural(null);
      },
      "image/jpeg",
      0.88
    );
  };

  const tooSmall = natural && (natural.w < outputWidth || natural.h < outputHeight);

  return (
    <div>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border-subtle bg-surface-raised px-4 py-2 text-xs font-bold text-foreground hover:border-border-strong">
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pickFile} />
        {src ? "Choose a different image" : `Choose ${label.toLowerCase()}`}
      </label>
      <p className="mt-1.5 text-[11px] text-muted-2">
        Recommended {outputWidth}×{outputHeight}. JPG, PNG, or WebP.
      </p>
      {error && <p className="mt-1.5 text-xs text-rival-red">{error}</p>}

      {src && (
        <div className="mt-3">
          <p className="mb-1.5 text-[11px] font-semibold text-muted">Crop preview: drag to reposition</p>
          <div
            ref={frameRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="relative w-full cursor-grab touch-none overflow-hidden rounded-xl bg-black ring-2 ring-rival-red active:cursor-grabbing"
            style={{ aspectRatio: `${outputWidth} / ${outputHeight}` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={src}
              alt=""
              onLoad={onLoad}
              draggable={false}
              className="pointer-events-none absolute left-0 top-0 max-w-none select-none"
              style={natural ? { width: dispW, height: dispH, transform: `translate(${offset.x}px, ${offset.y}px)` } : { opacity: 0 }}
            />
          </div>
          {natural && (
            <>
              <label className="mt-3 flex items-center gap-3 text-[11px] font-semibold text-muted">
                Zoom
                <input
                  type="range"
                  min="1"
                  max={MAX_ZOOM}
                  step="0.01"
                  value={zoom}
                  onChange={(e) => changeZoom(Number(e.target.value))}
                  className="flex-1 accent-rival-red"
                />
              </label>
              {tooSmall && (
                <p className="mt-1.5 text-[11px] text-amber-400">
                  This image is {natural.w}×{natural.h}, smaller than {outputWidth}×{outputHeight}, so it may look blurry.
                </p>
              )}
              <button
                type="button"
                onClick={applyCrop}
                className="mt-3 rounded-full bg-rival-red px-4 py-2 text-xs font-bold text-white hover:bg-red-600"
              >
                Use this crop
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
