"use client";

import { useMemo, useState } from "react";

// The bar path seen from the side: forward/back (cm, + toward the toes) against height (cm above
// where the bar started). Same scale on both axes, so the curve's shape is true to life. Phase
// points are marked and labelled; hover/drag shows time, height and speed at any point.

const W = 320;
const PAD = { top: 14, right: 14, bottom: 30, left: 40 };
const MARKS = [
  ["liftoff", "Liftoff"],
  ["knee", "Knee"],
  ["extension", "Extension"],
  ["top", "Top"],
  ["catch", "Catch"],
];

function niceStep(span) {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
}

const ticks = (min, max) => {
  const step = niceStep(max - min || 1);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 10) / 10);
  return out;
};

export default function BarPathChart({ series, marks, currentTime = null }) {
  const [hover, setHover] = useState(null);

  const geo = useMemo(() => {
    const pts = (series || []).filter((p) => p.x != null && p.y != null);
    if (pts.length < 2) return null;
    let xMin = Math.min(...pts.map((p) => p.x));
    let xMax = Math.max(...pts.map((p) => p.x));
    let yMin = Math.min(0, ...pts.map((p) => p.y));
    let yMax = Math.max(...pts.map((p) => p.y));
    // At least 40 cm wide so a straight pull doesn't look like a zig-zag.
    const xMid = (xMin + xMax) / 2;
    const xSpan = Math.max(40, xMax - xMin + 10);
    xMin = xMid - xSpan / 2;
    xMax = xMid + xSpan / 2;
    yMin -= 5;
    yMax += 5;
    const plotW = W - PAD.left - PAD.right;
    const scale = plotW / (xMax - xMin);
    // Equal scale: the height follows from the data, capped so a tall lift still fits a phone
    // (a very tall path is then drawn a little squashed; the axis labels keep the real numbers).
    const plotH = Math.min(340, Math.max(160, (yMax - yMin) * scale));
    const yScale = plotH / (yMax - yMin);
    const sx = (x) => PAD.left + (x - xMin) * scale;
    const sy = (y) => PAD.top + (yMax - y) * yScale;
    const d = pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join("");
    return { pts, sx, sy, d, H: PAD.top + plotH + PAD.bottom, xMin, xMax, yMin, yMax, plotH };
  }, [series]);

  if (!geo) return <p className="text-sm text-muted-2">No bar path to show.</p>;
  const { pts, sx, sy, d, H, xMin, xMax, yMin, yMax } = geo;

  const markPoints = MARKS.map(([key, label]) => {
    const i = marks?.[key];
    const p = i != null && i >= 0 ? series[i] : null;
    return p && p.x != null && p.y != null ? { key, label, p } : null;
  }).filter(Boolean);

  const nearestByTime = (t) => pts.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), pts[0]);
  const playing = currentTime != null ? nearestByTime(currentTime) : null;

  const onMove = (e) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    let best = null;
    let bestD = Infinity;
    for (const p of pts) {
      const dd = (sx(p.x) - x) ** 2 + (sy(p.y) - y) ** 2;
      if (dd < bestD) {
        bestD = dd;
        best = p;
      }
    }
    setHover(best);
  };

  const tip = hover;
  const tipLeft = tip ? Math.min(W - 120, Math.max(0, sx(tip.x) + 10)) : 0;
  const tipTop = tip ? Math.max(0, sy(tip.y) - 52) : 0;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none select-none"
        role="img"
        aria-label="Bar path from the side, height against forward and back movement"
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {/* Grid and axes: recessive. */}
        {ticks(yMin, yMax).map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.left} x2={W - PAD.right} y1={sy(v)} y2={sy(v)} stroke="var(--border-subtle)" strokeWidth="1" />
            <text x={PAD.left - 6} y={sy(v)} dy="0.32em" textAnchor="end" fontSize="10" fill="var(--muted)">
              {v}
            </text>
          </g>
        ))}
        {ticks(xMin, xMax).map((v) => (
          <g key={`x${v}`}>
            <line
              x1={sx(v)}
              x2={sx(v)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke={v === 0 ? "var(--border-strong)" : "var(--border-subtle)"}
              strokeWidth="1"
              strokeDasharray={v === 0 ? "3 3" : undefined}
            />
            <text x={sx(v)} y={H - PAD.bottom + 13} textAnchor="middle" fontSize="10" fill="var(--muted)">
              {v}
            </text>
          </g>
        ))}
        <text x={W - PAD.right} y={H - 4} textAnchor="end" fontSize="10" fill="var(--muted)">
          cm forward (toward toes) →
        </text>
        <text x={4} y={PAD.top - 4} fontSize="10" fill="var(--muted)">
          cm up
        </text>

        <path d={d} fill="none" stroke="var(--viz-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

        {markPoints.map(({ key, label, p }) => {
          const right = sx(p.x) < W / 2;
          return (
            <g key={key}>
              <circle cx={sx(p.x)} cy={sy(p.y)} r="4.5" fill="var(--foreground)" stroke="var(--surface)" strokeWidth="2" />
              <text
                x={sx(p.x) + (right ? 8 : -8)}
                y={sy(p.y)}
                dy="0.32em"
                textAnchor={right ? "start" : "end"}
                fontSize="10"
                fontWeight="700"
                fill="var(--foreground-secondary)"
                stroke="var(--surface)"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {label}
              </text>
            </g>
          );
        })}

        {playing && !tip && (
          <circle cx={sx(playing.x)} cy={sy(playing.y)} r="5" fill="var(--viz-1)" stroke="var(--surface)" strokeWidth="2" />
        )}
        {tip && (
          <>
            <line x1={sx(tip.x)} x2={sx(tip.x)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--muted-3)" strokeWidth="1" />
            <line x1={PAD.left} x2={W - PAD.right} y1={sy(tip.y)} y2={sy(tip.y)} stroke="var(--muted-3)" strokeWidth="1" />
            <circle cx={sx(tip.x)} cy={sy(tip.y)} r="5" fill="var(--viz-1)" stroke="var(--surface)" strokeWidth="2" />
          </>
        )}
      </svg>
      {tip && (
        <div
          className="pointer-events-none absolute rounded-lg border border-border-subtle bg-surface-raised px-2 py-1 text-[11px] leading-tight text-foreground shadow"
          style={{ left: `${(tipLeft / W) * 100}%`, top: `${(tipTop / H) * 100}%` }}
        >
          <p className="font-bold">{tip.t.toFixed(2)} s</p>
          <p className="text-foreground-secondary">
            {Math.round(tip.y)} cm up · {tip.x > 0 ? "+" : ""}
            {Math.round(tip.x)} cm
          </p>
          <p className="text-foreground-secondary">{Math.abs(tip.vy).toFixed(2)} m/s {tip.vy >= 0 ? "up" : "down"}</p>
        </div>
      )}
    </div>
  );
}

// The same path as a table (accessibility, and for anyone who wants the numbers).
export function BarPathTable({ series }) {
  const rows = (series || []).filter((_, i) => i % 3 === 0);
  return (
    <div className="max-h-64 overflow-auto rounded-xl border border-border-subtle">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-surface-raised text-muted">
          <tr>
            <th className="px-3 py-1.5 font-semibold">Time</th>
            <th className="px-3 py-1.5 font-semibold">Height</th>
            <th className="px-3 py-1.5 font-semibold">Forward</th>
            <th className="px-3 py-1.5 font-semibold">Speed up</th>
          </tr>
        </thead>
        <tbody className="text-foreground-secondary">
          {rows.map((p) => (
            <tr key={p.t} className="border-t border-border-subtle">
              <td className="px-3 py-1">{p.t.toFixed(2)} s</td>
              <td className="px-3 py-1">{p.y == null ? "—" : `${Math.round(p.y)} cm`}</td>
              <td className="px-3 py-1">{p.x == null ? "—" : `${Math.round(p.x)} cm`}</td>
              <td className="px-3 py-1">{p.vy == null ? "—" : `${p.vy.toFixed(2)} m/s`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
