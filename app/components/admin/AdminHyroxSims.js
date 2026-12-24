"use client";

import { useState } from "react";
import Link from "next/link";
import { DIVISIONS, SIMS_KEY, SIM_KEYS, SIM_LIMITS, cleanSimsConfig } from "@/app/lib/hyroxSims";
import { Field, Text, inputCls, labelCls, list, move, removeBtn, smallBtn, without } from "@/app/components/admin/AdminSafetyPrep";
import { SaveBar, useAdminConfig } from "@/app/components/admin/useAdminConfig";

// Admin > HYROX Sims (app/lib/hyroxSims.js): each simulation's name, description, runs, stations
// (name, distance or reps, weights per division for men and women) and guide video. Members see
// the weights for the division they pick.

function StationEditor({ station, onChange, onRemove, onMove }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border border-border-subtle p-2" data-testid="sim-station-editor">
      <div className="grid grid-cols-[1fr_6rem_auto_auto_auto_auto] items-center gap-1">
        <Text value={station.name} onChange={(v) => onChange({ name: v })} maxLength={40} aria-label="Station" />
        <Text value={station.amount} onChange={(v) => onChange({ amount: v })} maxLength={40} placeholder="e.g. 50 m" aria-label="Distance or reps" />
        <button type="button" className={smallBtn} onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="sim-weights-toggle">
          Weights
        </button>
        <button type="button" className={smallBtn} onClick={() => onMove(-1)} aria-label="Move up">
          ↑
        </button>
        <button type="button" className={smallBtn} onClick={() => onMove(1)} aria-label="Move down">
          ↓
        </button>
        <button type="button" className={removeBtn} onClick={onRemove} aria-label="Remove station">
          ✕
        </button>
      </div>
      {open && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {DIVISIONS.map((d) =>
            ["men", "women"].map((sex) => (
              <Field key={`${d.key}-${sex}`} label={`${d.label} · ${sex === "men" ? "Men" : "Women"}`}>
                <Text
                  value={station.weights?.[d.key]?.[sex] || ""}
                  onChange={(v) => onChange({ weights: { ...station.weights, [d.key]: { ...station.weights?.[d.key], [sex]: v } } })}
                  maxLength={40}
                  placeholder="e.g. 152 kg"
                  data-testid={`sim-weight-${d.key}-${sex}`}
                />
              </Field>
            ))
          )}
        </div>
      )}
    </li>
  );
}

function SimEditor({ sim, onChange }) {
  const stations = sim.stations;
  return (
    <section className="space-y-3 rounded-2xl border border-border-subtle bg-surface p-3" data-testid={`sim-editor-${sim.key}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold text-foreground">{sim.name}</h2>
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
          <input type="checkbox" checked={sim.hidden} onChange={(e) => onChange({ hidden: e.target.checked })} />
          Hidden from members
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name">
          <Text value={sim.name} onChange={(v) => onChange({ name: v })} maxLength={60} data-testid={`sim-name-${sim.key}`} />
        </Field>
        <Field label="Guide video (YouTube)">
          <Text value={sim.guideVideoUrl} onChange={(v) => onChange({ guideVideoUrl: v })} maxLength={300} placeholder="https://www.youtube.com/watch?v=…" />
        </Field>
        <Field label="Runs">
          <input type="number" min={0} max={SIM_LIMITS.runs} className={inputCls} value={sim.runs} onChange={(e) => onChange({ runs: e.target.value === "" ? 0 : Number(e.target.value) })} data-testid={`sim-runs-${sim.key}`} />
        </Field>
        <Field label="Each run">
          <Text value={sim.runLabel} onChange={(v) => onChange({ runLabel: v })} maxLength={30} placeholder="e.g. 1 km" data-testid={`sim-run-label-${sim.key}`} />
        </Field>
      </div>
      <Field label="Description">
        <textarea className={`${inputCls} min-h-14`} value={sim.description} onChange={(e) => onChange({ description: e.target.value })} maxLength={500} />
      </Field>
      <div>
        <p className={labelCls}>Stations, in order (after each run)</p>
        <ul className="mt-1 space-y-1.5">
          {stations.map((s, i) => (
            <StationEditor
              key={`${s.key}-${i}`}
              station={s}
              onChange={(p) => onChange({ stations: list(stations, i, p) })}
              onRemove={() => onChange({ stations: without(stations, i) })}
              onMove={(d) => onChange({ stations: move(stations, i, d) })}
            />
          ))}
        </ul>
        {stations.length < SIM_LIMITS.stations && (
          <button type="button" className={`${smallBtn} mt-1.5`} onClick={() => onChange({ stations: [...stations, { key: `station-${stations.length + 1}`, name: "New station", amount: "", weights: {} }] })}>
            + Station
          </button>
        )}
      </div>
    </section>
  );
}

export default function AdminHyroxSims() {
  const { draft, update, changed, loadError, busy, message, save } = useAdminConfig(SIMS_KEY, cleanSimsConfig);
  if (loadError) return <p className="text-sm text-rival-red">{loadError}</p>;
  if (!draft) return <p className="text-sm text-muted-2">Loading…</p>;
  return (
    <div className="space-y-6 pb-24" data-testid="admin-hyrox-sims">
      <div>
        <h1 className="text-lg font-extrabold text-foreground">HYROX Sims</h1>
        <p className="mt-1 text-xs text-muted">
          Personal simulations, badge only, in the HYROX category (behind its launch switch). Members log their total time and optional splits per run and station, with their division.{" "}
          <Link href="/hyrox-sims/full" className="font-semibold text-rival-red">
            See it as a member
          </Link>
        </p>
      </div>
      {SIM_KEYS.map((k) => (
        <SimEditor key={k} sim={draft.sims[k]} onChange={(p) => update({ sims: { ...draft.sims, [k]: { ...draft.sims[k], ...p } } })} />
      ))}
      <SaveBar busy={busy} changed={changed} message={message} onSave={save} testId="sims" />
    </div>
  );
}
