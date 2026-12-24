"use client";

import { useState } from "react";
import Link from "next/link";
import { READY_EXERCISES, READY_KEY, READY_LIMITS, READY_MAX_POINTS, READY_NAME, cleanReadyConfig, readyMax } from "@/app/lib/readyTest";
import { MEASURES, exerciseFor } from "@/app/lib/safetyPrep";
import { Field, GroupFields, MeasureInput, Num, Text, inputCls, labelCls, list, move, removeBtn, smallBtn, without } from "@/app/components/admin/AdminSafetyPrep";
import { SaveBar, useAdminConfig } from "@/app/components/admin/useAdminConfig";

// Admin > Kairos Ready (app/lib/readyTest.js): the test's events, each event's 0–100 scoring tables
// by gender and age group, the level cutoffs (Bronze, Silver, Gold, Elite), how often to retest,
// the intro and a guide video. Members' tests are re-scored from these tables whenever they change.

function ScoringTables({ event, onChange }) {
  const tables = event.tables || [];
  const set = (next) => onChange({ tables: next });
  return (
    <div className="space-y-2" data-testid="ready-tables">
      <p className={labelCls}>Scoring tables (a result at least this good scores the points, 0–{READY_MAX_POINTS})</p>
      {tables.map((t, i) => (
        <div key={i} className="space-y-1.5 rounded-lg border border-border-subtle p-2">
          <div className="grid grid-cols-[1fr_4.5rem_4.5rem_auto] items-center gap-1">
            <GroupFields row={t} onChange={(p) => set(list(tables, i, p))} />
            <button type="button" className={removeBtn} onClick={() => set(without(tables, i))}>
              Remove
            </button>
          </div>
          {t.rows.map((r, k) => (
            <div key={k} className="grid grid-cols-[1fr_5rem_auto] items-center gap-1">
              <MeasureInput measure={event.measure} value={r.value} onChange={(v) => set(list(tables, i, { rows: list(t.rows, k, { value: v }) }))} aria-label="Result" />
              <Num value={r.points} onChange={(v) => set(list(tables, i, { rows: list(t.rows, k, { points: v }) }))} placeholder="Score" aria-label="Score" />
              <button type="button" className={removeBtn} onClick={() => set(list(tables, i, { rows: without(t.rows, k) }))} aria-label="Remove row">
                ✕
              </button>
            </div>
          ))}
          {t.rows.length < READY_LIMITS.rows && (
            <button type="button" className={smallBtn} onClick={() => set(list(tables, i, { rows: [...t.rows, { value: null, points: null }] }))} data-testid="ready-add-row">
              + Row
            </button>
          )}
        </div>
      ))}
      {tables.length < READY_LIMITS.tables && (
        <button type="button" className={smallBtn} onClick={() => set([...tables, { sex: "any", ageMin: null, ageMax: null, rows: [{ value: null, points: null }] }])} data-testid="ready-add-table">
          + Scoring table
        </button>
      )}
    </div>
  );
}

function EventEditor({ event, onChange, onRemove, onMove }) {
  const [open, setOpen] = useState(false);
  const custom = event.exercise === "custom";
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface p-3" data-testid="ready-event-editor">
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-h-10 flex-1 text-left" aria-expanded={open}>
          <span className="block text-sm font-extrabold text-foreground">{event.label}</span>
          <span className="block text-[11px] text-muted-2">
            {event.tables.length ? `${event.tables.length} scoring table${event.tables.length === 1 ? "" : "s"}` : "no scoring tables yet"}
          </span>
        </button>
        <button type="button" className={smallBtn} onClick={() => onMove(-1)} aria-label="Move up">
          ↑
        </button>
        <button type="button" className={smallBtn} onClick={() => onMove(1)} aria-label="Move down">
          ↓
        </button>
        <button type="button" className={removeBtn} onClick={() => window.confirm(`Remove ${event.label} from the test?`) && onRemove()}>
          Remove
        </button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Exercise">
              <select
                className={inputCls}
                value={event.exercise}
                onChange={(e) => {
                  const ex = exerciseFor(e.target.value);
                  onChange({ exercise: ex.key, label: ex.key === "custom" ? event.label : ex.name, measure: ex.measure === "pass" ? "reps" : ex.measure, better: ex.better, tables: [] });
                }}
              >
                {READY_EXERCISES.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name shown">
              <Text value={event.label} onChange={(v) => onChange({ label: v })} maxLength={60} />
            </Field>
            {custom && (
              <>
                <Field label="Measured in">
                  <select className={inputCls} value={event.measure} onChange={(e) => onChange({ measure: e.target.value })}>
                    {MEASURES.filter((m) => m !== "pass").map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Better is">
                  <select className={inputCls} value={event.better} onChange={(e) => onChange({ better: e.target.value })}>
                    <option value="higher">Higher</option>
                    <option value="lower">Lower</option>
                  </select>
                </Field>
              </>
            )}
          </div>
          <Field label="Notes for members">
            <Text value={event.notes} onChange={(v) => onChange({ notes: v })} maxLength={300} placeholder="e.g. Strict pull-ups, full hang at the bottom" />
          </Field>
          <ScoringTables event={event} onChange={onChange} />
        </div>
      )}
    </section>
  );
}

const cutoffsRise = (levels) => {
  const set = levels.map((l) => (l.min === "" || l.min == null ? null : Number(l.min))).filter((v) => v != null);
  return set.every((v, i) => i === 0 || v > set[i - 1]);
};

export default function AdminReadyTest() {
  const { draft, update, changed, loadError, busy, message, save } = useAdminConfig(READY_KEY, cleanReadyConfig);
  if (loadError) return <p className="text-sm text-rival-red">{loadError}</p>;
  if (!draft) return <p className="text-sm text-muted-2">Loading…</p>;
  const events = draft.events;
  const max = readyMax(draft);
  return (
    <div className="space-y-6 pb-24" data-testid="admin-ready">
      <div>
        <h1 className="text-lg font-extrabold text-foreground">{READY_NAME}</h1>
        <p className="mt-1 text-xs text-muted">
          A personal test for every member (also listed in Safety Prep). Each event scores 0–{READY_MAX_POINTS} from the tables below, for a total out of {max}.
          Members&apos; tests are re-scored whenever you change a table.{" "}
          <Link href="/kairos-ready" className="font-semibold text-rival-red">
            See it as a member
          </Link>
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-extrabold text-foreground">Events</h2>
        {events.map((e, i) => (
          <EventEditor
            key={`${e.key}-${i}`}
            event={e}
            onChange={(p) => update({ events: list(events, i, p) })}
            onRemove={() => update({ events: without(events, i) })}
            onMove={(d) => update({ events: move(events, i, d) })}
          />
        ))}
        {events.length < READY_LIMITS.events && (
          <button
            type="button"
            className={smallBtn}
            onClick={() => {
              let key = "event";
              for (let n = 2; events.some((x) => x.key === key); n++) key = `event-${n}`;
              update({ events: [...events, { key, exercise: "custom", label: "New event", measure: "reps", better: "higher", notes: "", tables: [] }] });
            }}
            data-testid="ready-add-event"
          >
            + Event
          </button>
        )}
      </section>

      <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="ready-levels-editor">
        <h2 className="text-sm font-extrabold text-foreground">Levels (total to reach, out of {max})</h2>
        <p className="text-[11px] text-muted-2">A badge for each. A level needs a full test (every event scored). Blank: not given yet.</p>
        {!cutoffsRise(draft.levels) && (
          <p className="text-[11px] font-semibold text-amber-300" data-testid="ready-cutoff-order">
            Each level&apos;s total should be higher than the one before it (Bronze &lt; Silver &lt; Gold &lt; Elite).
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {draft.levels.map((l, i) => (
            <Field key={l.key} label={l.name}>
              <Num value={l.min} onChange={(v) => update({ levels: list(draft.levels, i, { min: v }) })} data-testid={`ready-cutoff-${l.key}`} />
            </Field>
          ))}
        </div>
      </section>

      <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3">
        <h2 className="text-sm font-extrabold text-foreground">Page</h2>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Retest every (days)">
            <Num value={draft.retestDays} onChange={(v) => update({ retestDays: v })} data-testid="ready-retest-days" />
          </Field>
          <Field label="Guide video (YouTube)">
            <Text value={draft.guideVideoUrl} onChange={(v) => update({ guideVideoUrl: v })} maxLength={300} placeholder="https://www.youtube.com/watch?v=…" />
          </Field>
        </div>
        <Field label="Intro (optional)">
          <textarea className={`${inputCls} min-h-16`} value={draft.intro || ""} onChange={(e) => update({ intro: e.target.value })} maxLength={600} />
        </Field>
      </section>

      <SaveBar busy={busy} changed={changed} message={message} onSave={save} testId="ready" />
    </div>
  );
}
