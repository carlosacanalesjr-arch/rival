"use client";

import { useState } from "react";
import { useTaperRules, resetTaperRules, saveTaperRules } from "@/app/lib/taper/eventsStore";
import {
  DEFAULT_TAPER_RULES,
  RULE_LIMITS,
  TAPER_EVENT_TYPES,
  describeRules,
  normalizeRules,
} from "@/app/lib/taper/taperConfig";

// Admin > Taper: the taper/deload rules for each event type. The defaults live in
// app/lib/taper/taperConfig.js; a save here overrides one type for every member (taper_rules),
// and Reset goes back to the file's defaults. Members' programs re-plan on their next load.

const inputCls =
  "w-full rounded-lg border border-border-subtle bg-background px-2 py-1.5 text-sm text-foreground focus:border-rival-red focus:outline-none";
const labelCls = "text-[10px] font-bold uppercase tracking-wide text-muted-2";

function RuleEditor({ type, label, rules, overridden, disabled }) {
  const [draft, setDraft] = useState(rules);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const set = (patch) => {
    setDraft((d) => ({ ...d, ...patch }));
    setMessage(null);
  };
  const setFinal = (patch) => set({ finalDays: { ...draft.finalDays, ...patch } });
  const clean = normalizeRules(type, draft);
  const changed = JSON.stringify(clean) !== JSON.stringify(rules);

  async function save() {
    setBusy(true);
    const res = await saveTaperRules(type, clean);
    setBusy(false);
    setMessage(res.error ? { error: res.error } : { ok: "Saved. Members' plans use it from their next load." });
  }
  async function reset() {
    setBusy(true);
    const res = await resetTaperRules(type);
    setBusy(false);
    if (res.error) setMessage({ error: res.error });
    else {
      setDraft(normalizeRules(type, DEFAULT_TAPER_RULES[type]));
      setMessage({ ok: "Back to the defaults in taperConfig.js." });
    }
  }

  return (
    <section className="rounded-xl border border-border-subtle bg-surface p-4" data-testid={`taper-rule-${type}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold text-foreground">{label}</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            overridden ? "bg-amber-500/15 text-amber-500" : "bg-surface-raised text-muted-2"
          }`}
        >
          {overridden ? "Edited here" : "Default"}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted">{describeRules(clean)}</p>

      <div className="mt-3">
        <p className={labelCls}>Taper weeks before the event (volume reduction for each)</p>
        <div className="mt-1.5 flex flex-wrap items-end gap-2">
          {draft.weeks.map((w, i) => (
            <label key={i} className="w-24">
              <span className="text-[10px] text-muted-2">
                {draft.weeks.length - i === 1 ? "Event week" : `${draft.weeks.length - i} wks out`}
              </span>
              <div className="flex items-center gap-1">
                <span className="text-sm text-muted">-</span>
                <input
                  type="number"
                  min={0}
                  max={RULE_LIMITS.maxReduction}
                  value={w}
                  aria-label={`Week ${i + 1} reduction`}
                  data-testid={`week-${i}`}
                  onChange={(e) => set({ weeks: draft.weeks.map((x, j) => (j === i ? e.target.value : x)) })}
                  className={inputCls}
                />
                <span className="text-sm text-muted">%</span>
              </div>
            </label>
          ))}
          <button
            type="button"
            disabled={draft.weeks.length >= RULE_LIMITS.maxWeeks}
            onClick={() => set({ weeks: [...draft.weeks, draft.weeks.at(-1) ?? 30] })}
            className="rounded-lg border border-border-subtle px-2 py-1.5 text-xs font-semibold text-foreground disabled:opacity-40"
          >
            + Week
          </button>
          <button
            type="button"
            disabled={draft.weeks.length === 0}
            onClick={() => set({ weeks: draft.weeks.slice(0, -1) })}
            className="rounded-lg border border-border-subtle px-2 py-1.5 text-xs font-semibold text-foreground disabled:opacity-40"
          >
            − Week
          </button>
        </div>
        <p className="mt-1 text-[11px] text-muted-2">Listed earliest first; the last one is the week of the event.</p>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label>
          <span className={labelCls}>Reduce</span>
          <select value={draft.volumeBasis} onChange={(e) => set({ volumeBasis: e.target.value })} className={inputCls}>
            <option value="sets">Sets / reps</option>
            <option value="mileage">Mileage</option>
          </select>
        </label>
        <label>
          <span className={labelCls}>Intensity</span>
          <select value={draft.intensity} onChange={(e) => set({ intensity: e.target.value })} className={inputCls}>
            <option value="keep">Keep</option>
            <option value="some">Keep some</option>
            <option value="reduce">Reduce</option>
          </select>
        </label>
        <label>
          <span className={labelCls}>Last days before</span>
          <select
            value={draft.finalDays.mode}
            onChange={(e) => setFinal({ mode: e.target.value })}
            className={inputCls}
            data-testid="final-mode"
          >
            <option value="off">As planned</option>
            <option value="light">Light</option>
            <option value="rest">Rest</option>
          </select>
        </label>
        <label>
          <span className={labelCls}>How many days</span>
          <input
            type="number"
            min={0}
            max={RULE_LIMITS.maxFinalDays}
            value={draft.finalDays.days}
            disabled={draft.finalDays.mode === "off"}
            onChange={(e) => setFinal({ days: e.target.value })}
            className={inputCls}
          />
        </label>
        {draft.finalDays.mode === "light" && (
          <label>
            <span className={labelCls}>Light day volume</span>
            <div className="flex items-center gap-1">
              <span className="text-sm text-muted">-</span>
              <input
                type="number"
                min={0}
                max={RULE_LIMITS.maxReduction}
                value={draft.finalDays.lightReduction}
                onChange={(e) => setFinal({ lightReduction: e.target.value })}
                className={inputCls}
              />
              <span className="text-sm text-muted">%</span>
            </div>
          </label>
        )}
        <label>
          <span className={labelCls}>Recovery days after</span>
          <input
            type="number"
            min={0}
            max={RULE_LIMITS.maxRecoveryDays}
            value={draft.recoveryDays}
            onChange={(e) => set({ recoveryDays: e.target.value })}
            className={inputCls}
            data-testid="recovery-days"
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled || busy || !changed}
          onClick={save}
          className="rounded-full bg-rival-red px-4 py-1.5 text-xs font-bold text-white disabled:opacity-40"
          data-testid="taper-save"
        >
          {busy ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          disabled={disabled || busy || !overridden}
          onClick={reset}
          className="rounded-full border border-border-subtle px-4 py-1.5 text-xs font-semibold text-foreground disabled:opacity-40"
          data-testid="taper-reset"
        >
          Reset to default
        </button>
        {message?.ok && <span className="text-xs text-emerald-500">{message.ok}</span>}
        {message?.error && <span className="text-xs text-rival-red">{message.error}</span>}
      </div>
    </section>
  );
}

export default function AdminTaperRules() {
  const { allRules, overrides, status } = useTaperRules();
  const loading = status === "loading" || status === "idle";
  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
      <div>
        <h1 className="text-xl font-extrabold text-foreground">Taper rules</h1>
        <p className="mt-1 text-sm text-muted">
          How programs taper before a member&apos;s event and recover after it. Defaults come from{" "}
          <code className="text-xs">app/lib/taper/taperConfig.js</code>; changes here apply to every member. The original
          programs are never changed.
        </p>
      </div>
      {status === "missing" && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-500" data-testid="taper-missing">
          Run <code className="text-xs">20261231000000_member_events.sql</code> in Supabase to edit rules here. Until then,
          members get the defaults from the config file.
        </p>
      )}
      {status === "error" && <p className="text-sm text-rival-red">Couldn&apos;t load the saved rules. Showing the defaults.</p>}
      {loading ? (
        <p className="text-sm text-muted-2">Loading…</p>
      ) : (
        TAPER_EVENT_TYPES.map(({ id, label }) => (
          <RuleEditor
            key={id}
            type={id}
            label={label}
            rules={allRules[id]}
            overridden={Boolean(overrides?.[id])}
            disabled={status !== "ready"}
          />
        ))
      )}
    </main>
  );
}
