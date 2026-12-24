"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import GuideVideo from "@/app/components/GuideVideo";
import { usePersonalTest } from "@/app/lib/personalTestClient";
import { formatRunDay } from "@/app/lib/runningGoals";
import { DIVISIONS, bestSim, divisionLabel, formatSimTime, parseSimTime, segmentsFor, simBadgeTitle, weightFor } from "@/app/lib/hyroxSims";

// One HYROX simulation (/hyrox-sims/<full|short>): the format with weights for the member's
// division, their best time and history, and the log form (total time, optional splits).

const day = (d) => (d ? formatRunDay(d) : "");

function LogSimModal({ sim, today, division, onClose, onSave }) {
  const segments = useMemo(() => segmentsFor(sim), [sim]);
  const [date, setDate] = useState(today);
  const [div, setDiv] = useState(division);
  const [total, setTotal] = useState("");
  const [splits, setSplits] = useState({});
  const [showSplits, setShowSplits] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const totalSec = parseSimTime(total);
  const parsedSplits = Object.fromEntries(segments.map((s) => [s.key, splits[s.key] ? parseSimTime(splits[s.key]) : null]));
  const badSplits = segments.filter((s) => splits[s.key] && parsedSplits[s.key] == null);
  const submit = async (e) => {
    e.preventDefault();
    if (totalSec == null || badSplits.length) return;
    setSaving(true);
    setError(null);
    const r = await onSave({ date, division: div, total: totalSec, splits: Object.fromEntries(Object.entries(parsedSplits).filter(([, v]) => v != null)) });
    if (!r.ok) {
      setError(r.error || "Couldn't save. Try again.");
      setSaving(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Log a simulation" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 sm:rounded-2xl" data-testid="sim-form">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Log your {sim.name}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            ✕
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-muted" htmlFor="sim-date">
              Day
            </label>
            <input id="sim-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground" />
          </div>
          <div>
            <span className="text-xs font-medium text-muted">Division</span>
            <div className="mt-1.5 flex gap-1" role="radiogroup" aria-label="Division">
              {DIVISIONS.map((d) => (
                <button key={d.key} type="button" role="radio" aria-checked={div === d.key} onClick={() => setDiv(d.key)} className={`min-h-10 flex-1 rounded-xl border text-sm font-semibold ${div === d.key ? "border-rival-red bg-rival-red/15 text-foreground" : "border-border-subtle text-muted"}`}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <label className="text-xs font-medium text-muted" htmlFor="sim-total">
            Total time (h:mm:ss or mm:ss)
          </label>
          <input id="sim-total" value={total} onChange={(e) => setTotal(e.target.value)} inputMode="numeric" placeholder="e.g. 1:15:30" className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 font-mono text-sm text-foreground placeholder:text-muted-3" data-testid="sim-total" />
          {total && totalSec == null && <p className="mt-1 text-xs text-rival-red">Use h:mm:ss or mm:ss.</p>}
        </div>
        <button type="button" onClick={() => setShowSplits((v) => !v)} className="text-meta font-semibold text-rival-red" aria-expanded={showSplits} data-testid="sim-splits-toggle">
          {showSplits ? "Hide splits" : "+ Add splits (optional)"}
        </button>
        {showSplits && (
          <div className="space-y-2">
            {segments.map((s) => (
              <div key={s.key} className="grid grid-cols-[1fr_6rem] items-center gap-2">
                <label htmlFor={`split-${s.key}`} className={`text-meta ${s.kind === "run" ? "text-muted" : "font-semibold text-foreground-secondary"}`}>
                  {s.label}
                </label>
                <input id={`split-${s.key}`} value={splits[s.key] || ""} onChange={(e) => setSplits((x) => ({ ...x, [s.key]: e.target.value }))} placeholder="m:ss" className="w-full rounded-lg border border-border-subtle bg-background px-2 py-1.5 font-mono text-sm text-foreground placeholder:text-muted-3" />
              </div>
            ))}
            {badSplits.length > 0 && <p className="text-xs text-rival-red">Check: {badSplits.map((s) => s.label).join(", ")}.</p>}
          </div>
        )}
        {error && <p className="text-center text-xs text-rival-red">{error}</p>}
        <button type="submit" disabled={totalSec == null || badSplits.length > 0 || saving} className="btn btn-primary w-full" data-testid="sim-save">
          {saving ? "Saving…" : "Save"}
        </button>
      </form>
    </div>
  );
}

export default function HyroxSimScreen({ simKey }) {
  const router = useRouter();
  const { data, error, loading, act } = usePersonalTest("/api/hyrox-sims");
  const [logging, setLogging] = useState(false);
  const [toast, setToast] = useState(null);
  const [open, setOpen] = useState(null);
  const sim = data?.config?.sims?.[simKey] || null;
  const logs = useMemo(() => (data?.me?.logs || []).filter((l) => l.sim === simKey), [data, simKey]);
  const lastDivision = logs.at(-1)?.division || "open";
  const [divisionChoice, setDivision] = useState(null);
  const division = divisionChoice || lastDivision;
  const best = bestSim(logs, simKey);
  const bestInDiv = bestSim(logs, simKey, division);
  const segments = useMemo(() => (sim ? segmentsFor(sim) : []), [sim]);
  const earned = Boolean(data?.me?.badges?.[simKey]);

  const showToast = (t) => {
    setToast(t);
    setTimeout(() => setToast(null), 3500);
  };
  const save = async (body) => {
    const r = await act({ action: "log", sim: simKey, ...body });
    if (r.ok) {
      setLogging(false);
      setDivision(body.division);
      const isBest = !best || body.total < best.total;
      showToast(r.newBadges?.length ? `Badge earned: ${simBadgeTitle(sim)} 🏅` : isBest ? "New best time!" : "Saved");
    }
    return r;
  };
  const remove = async (l) => {
    if (!window.confirm(`Delete your ${formatSimTime(l.total)} from ${day(l.date)}?`)) return;
    const r = await act({ action: "delete", id: l.id });
    showToast(r.ok ? "Deleted" : r.error);
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-28 pt-6 lg:max-w-2xl" data-testid="sim-screen">
        <button type="button" onClick={() => router.push("/challenges/hyrox")} className="-ml-2 flex min-h-11 items-center gap-1 px-2 text-meta text-foreground-secondary">
          ← HYROX
        </button>
        {loading ? (
          <p className="mt-6 text-meta text-muted-2">Loading…</p>
        ) : !sim ? (
          <p className="mt-6 text-meta text-muted-2">{error || "That simulation isn't available."}</p>
        ) : (
          <div className="mt-2 space-y-8">
            <div>
              <p className="text-label uppercase text-muted-2">HYROX · Personal · Badge only</p>
              <h1 className="text-heading text-foreground">{sim.name}</h1>
              {sim.description && <p className="mt-1 text-body text-muted">{sim.description}</p>}
            </div>

            <section className="rounded-3xl border border-border-subtle bg-surface p-4" data-testid="sim-best">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-meta text-muted-2">Your best{best ? ` · ${divisionLabel(best.division)}` : ""}</p>
                  <p className="font-mono text-display tabular-nums text-foreground">{best ? formatSimTime(best.total) : "—"}</p>
                  {best && <p className="text-meta text-muted-2">{day(best.date)}</p>}
                  {bestInDiv && best && bestInDiv.id !== best.id && (
                    <p className="text-meta text-muted-2">
                      Best in {divisionLabel(division)}: {formatSimTime(bestInDiv.total)}
                    </p>
                  )}
                </div>
                <span className={`rounded-full px-3 py-1 text-[11px] font-semibold ${earned ? "bg-rival-red/15 text-foreground" : "bg-surface-2 text-muted-2"}`} data-testid={earned ? "sim-badge-earned" : "sim-badge-locked"}>
                  {earned ? "🏅 Badge earned" : "Finish one for the badge"}
                </span>
              </div>
              <button type="button" onClick={() => setLogging(true)} className="btn btn-primary mt-4 w-full" data-testid="sim-log">
                Log a simulation
              </button>
            </section>

            <GuideVideo url={sim.guideVideoUrl} />

            <section>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-subheading text-foreground">The format</h2>
                <div className="flex gap-1" role="radiogroup" aria-label="Division for weights">
                  {DIVISIONS.map((d) => (
                    <button key={d.key} type="button" role="radio" aria-checked={division === d.key} onClick={() => setDivision(d.key)} className={`min-h-8 rounded-full border px-3 text-[11px] font-semibold ${division === d.key ? "border-rival-red bg-rival-red/15 text-foreground" : "border-border-subtle text-muted"}`} data-testid={`sim-division-${d.key}`}>
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              <ol className="mt-2 divide-y divide-border-subtle border-y border-border-subtle" data-testid="sim-format">
                {segments.map((s) => {
                  const w = s.station ? weightFor(s.station, division, data.sex) : "";
                  return (
                    <li key={s.key} className="flex items-center justify-between gap-3 py-2">
                      <span className={`text-body ${s.kind === "run" ? "text-muted" : "font-semibold text-foreground"}`}>{s.label}</span>
                      {w && <span className="text-meta text-foreground-secondary">{w}</span>}
                    </li>
                  );
                })}
              </ol>
            </section>

            {logs.length > 0 && (
              <section>
                <h2 className="text-subheading text-foreground">Your history</h2>
                <ul className="mt-2 space-y-2" data-testid="sim-history">
                  {[...logs].reverse().map((l) => {
                    const hasSplits = Object.keys(l.splits || {}).length > 0;
                    return (
                      <li key={l.id} className="rounded-xl border border-border-subtle bg-surface p-3 text-meta">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            <span className="font-mono">{formatSimTime(l.total)}</span> · {divisionLabel(l.division)} · {day(l.date)}
                            {best?.id === l.id ? " · Best" : ""}
                          </span>
                          <span className="flex shrink-0 gap-1">
                            {hasSplits && (
                              <button type="button" onClick={() => setOpen(open === l.id ? null : l.id)} className="min-h-8 px-2 text-muted hover:text-foreground" aria-expanded={open === l.id}>
                                Splits
                              </button>
                            )}
                            <button type="button" onClick={() => remove(l)} className="min-h-8 px-2 text-muted-2 hover:text-rival-red">
                              Delete
                            </button>
                          </span>
                        </div>
                        {open === l.id && (
                          <ul className="mt-2 grid grid-cols-2 gap-x-4 text-[11px] text-muted">
                            {segments
                              .filter((s) => l.splits[s.key] != null)
                              .map((s) => (
                                <li key={s.key} className="flex justify-between">
                                  <span className="truncate">{s.label}</span>
                                  <span className="font-mono text-foreground-secondary">{formatSimTime(l.splits[s.key])}</span>
                                </li>
                              ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>
        )}
      </main>
      {toast && (
        <div role="status" className="fixed bottom-28 left-1/2 z-40 w-max max-w-[90vw] -translate-x-1/2 rounded-full bg-rival-red px-5 py-2.5 text-center text-meta font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
      {logging && sim && <LogSimModal sim={sim} today={data.today} division={division} onClose={() => setLogging(false)} onSave={save} />}
      <BottomNav wide />
    </div>
  );
}
