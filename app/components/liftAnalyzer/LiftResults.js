"use client";

import { useCallback, useState } from "react";
import OverlayPlayer from "@/app/components/liftAnalyzer/OverlayPlayer";
import BarPathChart, { BarPathTable } from "@/app/components/liftAnalyzer/BarPathChart";
import CoachPanel from "@/app/components/liftAnalyzer/CoachPanel";
import { liftTypeLabel } from "@/app/lib/liftAnalyzer/liftConfig";

// Everything a lift's analysis shows: video + overlay, bar path chart, speeds, phase timing and
// joint angles. Used right after analyzing and when opening a saved lift. `children` goes under
// the numbers (the Save / Delete buttons).

const fmt = (v, unit, digits = 0) => (v == null ? "—" : `${Number(v).toFixed(digits)}${unit}`);

function Stat({ label, value, sub }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <p className="text-[11px] font-semibold text-muted">{label}</p>
      <p className="mt-0.5 text-2xl font-extrabold text-foreground">{value}</p>
      {sub && <p className="text-[11px] text-muted-2">{sub}</p>}
    </div>
  );
}

function Section({ title, children, note }) {
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface p-4">
      <p className="text-sm font-bold text-foreground">{title}</p>
      {note && <p className="mt-0.5 text-[11px] text-muted-2">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function PhaseTiming({ phases }) {
  const split = phases?.firstPullS != null || phases?.secondPullS != null || phases?.pullS == null;
  const rows = [
    ...(split
      ? [
          ["First pull", "Floor to knee", phases?.firstPullS],
          ["Second pull", "Knee to full extension", phases?.secondPullS],
        ]
      : [["First + second pull", "Floor to full extension", phases.pullS]]),
    ["Turnover", "Extension to the bar's highest point", phases?.turnoverS],
    ["Catch", "Highest point until the bar settles", phases?.catchPhaseS],
  ];
  const total = rows.reduce((s, r) => s + (r[2] || 0), 0);
  return (
    <div className="space-y-2.5">
      {rows.map(([name, desc, s]) => (
        <div key={name}>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">
              {name} <span className="text-[11px] font-normal text-muted-2">{desc}</span>
            </p>
            <p className="text-sm font-bold text-foreground">{fmt(s, " s", 2)}</p>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-surface-raised">
            {s != null && total > 0 && (
              <div className="h-1.5 rounded-full bg-[var(--viz-1)]" style={{ width: `${Math.max(2, (s / total) * 100)}%` }} />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Angles({ angles }) {
  const joints = [
    ["Hip", "hip"],
    ["Knee", "knee"],
    ["Shoulder", "shoulder"],
  ];
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="text-[11px] text-muted">
          <th className="pb-1.5 font-semibold">Joint</th>
          <th className="pb-1.5 text-right font-semibold">At the start</th>
          <th className="pb-1.5 text-right font-semibold">Full extension</th>
        </tr>
      </thead>
      <tbody>
        {joints.map(([label, key]) => (
          <tr key={key} className="border-t border-border-subtle">
            <td className="py-1.5 font-semibold text-foreground">{label}</td>
            <td className="py-1.5 text-right text-foreground-secondary">{fmt(angles?.start?.[key], "°")}</td>
            <td className="py-1.5 text-right text-foreground-secondary">{fmt(angles?.extension?.[key], "°")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function LiftResults({ videoSrc, result, overlay, tips, onTips, children }) {
  const [time, setTime] = useState(null);
  const [showTable, setShowTable] = useState(false);
  const onTime = useCallback((t) => setTime(Math.round(t * 30) / 30), []);

  const forward = result.barOffsetAtTopCm;

  return (
    <div className="space-y-3">
      <OverlayPlayer src={videoSrc} overlay={overlay} onTime={onTime} />

      {result.warnings?.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground-secondary">
          {result.warnings.map((w) => (
            <p key={w} className="flex gap-1.5">
              <span aria-hidden>⚠️</span>
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Stat label="Peak bar speed" value={fmt(result.peakSpeedMs, " m/s", 2)} sub="Fastest upward speed" />
        <Stat label="Average bar speed" value={fmt(result.avgSpeedMs, " m/s", 2)} sub="Liftoff to the highest point" />
        <Stat label="Bar height" value={fmt(result.peakHeightCm, " cm")} sub="Highest point above the start" />
        <Stat
          label="Bar at the top"
          value={forward == null ? "—" : `${Math.abs(forward)} cm`}
          sub={forward == null ? "" : forward === 0 ? "Right over the start" : forward > 0 ? "Forward of the start" : "Behind the start"}
        />
      </div>

      <Section
        title="Bar path"
        note={`${liftTypeLabel(result.liftType)} from the side, lifter facing right. Tap or drag the chart for exact numbers.`}
      >
        <BarPathChart series={result.series} marks={result.marks} currentTime={time} />
        <button onClick={() => setShowTable((v) => !v)} className="mt-2 text-xs font-semibold text-muted underline">
          {showTable ? "Hide the numbers" : "Show as a table"}
        </button>
        {showTable && (
          <div className="mt-2">
            <BarPathTable series={result.series} />
          </div>
        )}
      </Section>

      <Section title="Phase timing">
        <PhaseTiming phases={result.phases} />
      </Section>

      <Section title="Joint angles" note="Measured on the side facing the camera. 180° is straight.">
        <Angles angles={result.angles} />
      </Section>

      {children}

      <CoachPanel result={result} tips={tips} onTips={onTips} />
    </div>
  );
}
