"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { authFetch } from "@/app/lib/authFetch";
import {
  AGENCY_LEVELS,
  DISCLAIMER,
  EXERCISES,
  LIMITS,
  MEASURES,
  SAFETY_MIGRATION,
  SCORING,
  STAGES,
  THRESHOLD_FIELDS,
  cleanSafetyConfig,
  exerciseFor,
  formatMeasure,
  parseMeasure,
} from "@/app/lib/safetyPrep";

// Admin > Safety Prep (app/lib/safetyPrep.js): agencies (federal, state, local department, fire
// service), their practice assessments and events, passing standards by gender and age group or
// points tables, time limits, rest, equipment, cadence, step height, weights, the official source
// and when it was last verified; the Academy Readiness badge thresholds; the Step Test challenge's
// metronome, instructions and demo video. Nothing is filled in by Kairos: every number is entered
// and verified here. Saved as one value (challenge_templates key "safety_prep").

export const inputCls =
  "w-full rounded-lg border border-border-subtle bg-background px-2 py-1.5 text-sm text-foreground focus:border-rival-red focus:outline-none";
export const labelCls = "text-[10px] font-bold uppercase tracking-wide text-muted-2";
export const smallBtn = "min-h-8 rounded-full border border-border-subtle px-2.5 text-[11px] font-semibold text-muted hover:text-foreground";
export const removeBtn = "min-h-8 px-2 text-[11px] font-semibold text-muted-2 hover:text-rival-red";

const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
const numOr = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export function Field({ label, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className={labelCls}>{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

export function Text({ value, onChange, ...rest }) {
  return <input className={inputCls} value={value ?? ""} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function Num({ value, onChange, ...rest }) {
  return <input className={inputCls} inputMode="numeric" value={value ?? ""} onChange={(e) => onChange(numOr(e.target.value))} {...rest} />;
}

// A value in an event's measure: m:ss for time, 9.4 for a beep level, a number otherwise.
export function MeasureInput({ measure, value, onChange, ...rest }) {
  const shown = value == null ? "" : measure === "level" ? `${Math.floor(value / 100)}.${value % 100}` : measure === "time" ? formatMeasure("time", value) : String(value);
  const [draft, setDraft] = useState(shown);
  const [prev, setPrev] = useState(shown);
  if (shown !== prev) {
    setPrev(shown);
    setDraft(shown);
  }
  const parsed = draft.trim() === "" ? null : parseMeasure(measure, draft);
  const bad = draft.trim() !== "" && parsed == null;
  return (
    <input
      className={`${inputCls} ${bad ? "border-rival-red" : ""}`}
      value={draft}
      placeholder={measure === "time" ? "m:ss" : measure === "level" ? "9.4" : measure === "pass" ? "1" : "0"}
      onChange={(e) => {
        setDraft(e.target.value);
        const p = e.target.value.trim() === "" ? null : parseMeasure(measure, e.target.value);
        if (p != null || e.target.value.trim() === "") onChange(p);
      }}
      aria-invalid={bad}
      {...rest}
    />
  );
}

export function GroupFields({ row, onChange }) {
  return (
    <>
      <select className={inputCls} value={row.sex} onChange={(e) => onChange({ sex: e.target.value })} aria-label="Gender">
        <option value="any">Everyone</option>
        <option value="male">Men</option>
        <option value="female">Women</option>
      </select>
      <Num value={row.ageMin} onChange={(v) => onChange({ ageMin: v })} placeholder="Age from" aria-label="Age from" />
      <Num value={row.ageMax} onChange={(v) => onChange({ ageMax: v })} placeholder="Age to" aria-label="Age to" />
    </>
  );
}

export const list = (arr, i, patch) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x));
export const without = (arr, i) => arr.filter((_, j) => j !== i);
export const move = (arr, i, d) => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};

function Standards({ event, onChange }) {
  const rows = event.standards || [];
  const set = (next) => onChange({ standards: next });
  return (
    <div className="space-y-1.5" data-testid="standards">
      <p className={labelCls}>Passing standard ({event.better === "lower" ? "at or under" : "at or over"}) by gender and age group</p>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_4.5rem_4.5rem_5rem_auto] items-center gap-1">
          <GroupFields row={r} onChange={(p) => set(list(rows, i, p))} />
          <MeasureInput measure={event.measure} value={r.value} onChange={(v) => set(list(rows, i, { value: v }))} aria-label="Standard" />
          <button type="button" className={removeBtn} onClick={() => set(without(rows, i))} aria-label="Remove standard">
            ✕
          </button>
        </div>
      ))}
      {rows.length < LIMITS.standards && (
        <button type="button" className={smallBtn} onClick={() => set([...rows, { sex: "any", ageMin: null, ageMax: null, value: null }])} data-testid="add-standard">
          + Standard
        </button>
      )}
    </div>
  );
}

function PointsTables({ event, onChange }) {
  const tables = event.pointsTables || [];
  const set = (next) => onChange({ pointsTables: next });
  return (
    <div className="space-y-2" data-testid="points-tables">
      <p className={labelCls}>Points tables by gender and age group (a result at least this good scores the points)</p>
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
              <Num value={r.points} onChange={(v) => set(list(tables, i, { rows: list(t.rows, k, { points: v }) }))} placeholder="Points" aria-label="Points" />
              <button type="button" className={removeBtn} onClick={() => set(list(tables, i, { rows: without(t.rows, k) }))} aria-label="Remove row">
                ✕
              </button>
            </div>
          ))}
          {t.rows.length < LIMITS.tableRows && (
            <button type="button" className={smallBtn} onClick={() => set(list(tables, i, { rows: [...t.rows, { value: null, points: null }] }))}>
              + Row
            </button>
          )}
        </div>
      ))}
      <button type="button" className={smallBtn} onClick={() => set([...tables, { sex: "any", ageMin: null, ageMax: null, rows: [{ value: null, points: null }] }])} data-testid="add-table">
        + Points table
      </button>
    </div>
  );
}

function EventEditor({ event, scoring, onChange, onRemove, onMove }) {
  const ex = exerciseFor(event.exercise);
  const custom = event.exercise === "custom";
  const paced = ex?.paced;
  return (
    <div className="space-y-2 rounded-xl border border-border-subtle bg-background p-3" data-testid="event-editor">
      <div className="flex items-center gap-1">
        <p className="flex-1 truncate text-sm font-bold text-foreground">{event.label || ex?.name}</p>
        <button type="button" className={smallBtn} onClick={() => onMove(-1)} aria-label="Move up">
          ↑
        </button>
        <button type="button" className={smallBtn} onClick={() => onMove(1)} aria-label="Move down">
          ↓
        </button>
        <button type="button" className={removeBtn} onClick={onRemove}>
          Remove
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Exercise">
          <select
            className={inputCls}
            value={event.exercise}
            onChange={(e) => {
              const next = exerciseFor(e.target.value);
              onChange({ exercise: next.key, label: next.key === "custom" ? event.label : next.name, measure: next.measure, better: next.better });
            }}
            data-testid="event-exercise"
          >
            {EXERCISES.map((x) => (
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
                {MEASURES.map((m) => (
                  <option key={m} value={m}>
                    {m === "pass" ? "completed / not" : m}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Better is">
              <select className={inputCls} value={event.better} onChange={(e) => onChange({ better: e.target.value })} disabled={event.measure === "pass"}>
                <option value="higher">Higher</option>
                <option value="lower">Lower</option>
              </select>
            </Field>
          </>
        )}
        <Field label="Time limit (seconds)">
          <Num value={event.timeLimitSeconds} onChange={(v) => onChange({ timeLimitSeconds: v })} placeholder="none" />
        </Field>
        <Field label="Rest after (seconds)">
          <Num value={event.restSeconds} onChange={(v) => onChange({ restSeconds: v })} placeholder="none" />
        </Field>
        {paced && (
          <>
            <Field label="Cadence (beats / min)">
              <Num value={event.cadence} onChange={(v) => onChange({ cadence: v })} placeholder="e.g. from the source" />
            </Field>
            <Field label="Step height">
              <Text value={event.stepHeight} onChange={(v) => onChange({ stepHeight: v })} maxLength={40} />
            </Field>
          </>
        )}
        <Field label="Weight">
          <Text value={event.weight} onChange={(v) => onChange({ weight: v })} maxLength={60} placeholder="e.g. vest weight" />
        </Field>
        <Field label="Demo video (https)">
          <Text value={event.demoVideoUrl} onChange={(v) => onChange({ demoVideoUrl: v })} maxLength={300} />
        </Field>
      </div>
      <Field label="Equipment">
        <Text value={event.equipment} onChange={(v) => onChange({ equipment: v })} maxLength={200} />
      </Field>
      <Field label="Instructions / notes">
        <textarea className={`${inputCls} min-h-14`} value={event.notes || ""} onChange={(e) => onChange({ notes: e.target.value })} maxLength={400} />
      </Field>
      {scoring === "points" ? (
        <>
          <PointsTables event={event} onChange={onChange} />
          <Field label="Fewest points to pass this event (blank: more than 0)">
            <Num value={event.minPoints} onChange={(v) => onChange({ minPoints: v })} />
          </Field>
        </>
      ) : (
        <Standards event={event} onChange={onChange} />
      )}
    </div>
  );
}

function AssessmentEditor({ assessment, onChange, onRemove }) {
  const events = assessment.events;
  const setEvents = (next) => onChange({ events: next });
  return (
    <div className="space-y-2 rounded-xl border border-border-subtle p-3" data-testid="assessment-editor">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm font-extrabold text-foreground">{assessment.name || "Assessment"}</p>
        <button type="button" className={removeBtn} onClick={onRemove}>
          Remove
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name">
          <Text value={assessment.name} onChange={(v) => onChange({ name: v })} maxLength={80} data-testid="assessment-name" />
        </Field>
        <Field label="Stage">
          <select className={inputCls} value={assessment.stage} onChange={(e) => onChange({ stage: e.target.value })}>
            {STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Scoring">
          <select className={inputCls} value={assessment.scoring} onChange={(e) => onChange({ scoring: e.target.value })} data-testid="assessment-scoring">
            {SCORING.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        {assessment.scoring === "points" && (
          <Field label="Total points to pass">
            <Num value={assessment.passPoints} onChange={(v) => onChange({ passPoints: v })} />
          </Field>
        )}
        <Field label="Official source link (https)">
          <Text value={assessment.sourceUrl} onChange={(v) => onChange({ sourceUrl: v })} maxLength={300} data-testid="assessment-source-url" />
        </Field>
        <Field label="Source name">
          <Text value={assessment.sourceName} onChange={(v) => onChange({ sourceName: v })} maxLength={80} placeholder="e.g. Official site" />
        </Field>
        <Field label="Last verified">
          <input type="date" className={inputCls} value={assessment.lastVerified || ""} onChange={(e) => onChange({ lastVerified: e.target.value })} data-testid="assessment-verified" />
        </Field>
        <label className="flex items-center gap-2 pt-5 text-xs text-foreground-secondary">
          <input type="checkbox" checked={assessment.practiceOnly} onChange={(e) => onChange({ practiceOnly: e.target.checked })} />
          Practice only
        </label>
      </div>
      <Field label="Guide video (YouTube link, optional)">
        <Text value={assessment.guideVideoUrl} onChange={(v) => onChange({ guideVideoUrl: v })} maxLength={300} placeholder="https://www.youtube.com/watch?v=…" data-testid="assessment-guide-video" />
      </Field>
      <Field label="Notes for members">
        <textarea className={`${inputCls} min-h-14`} value={assessment.notes || ""} onChange={(e) => onChange({ notes: e.target.value })} maxLength={1000} />
      </Field>
      <p className={labelCls}>Events, in order</p>
      {events.map((e, i) => (
        <EventEditor
          key={i}
          event={e}
          scoring={assessment.scoring}
          onChange={(p) => setEvents(list(events, i, p))}
          onRemove={() => setEvents(without(events, i))}
          onMove={(d) => setEvents(move(events, i, d))}
        />
      ))}
      {events.length < LIMITS.events && (
        <button
          type="button"
          className={smallBtn}
          onClick={() => {
            const ex = EXERCISES[0];
            let key = slug(ex.key);
            while (events.some((x) => x.key === key)) key = `${key}-2`;
            setEvents([...events, { key, exercise: ex.key, label: ex.name, measure: ex.measure, better: ex.better, standards: [], pointsTables: [] }]);
          }}
          data-testid="add-event"
        >
          + Event
        </button>
      )}
    </div>
  );
}

function AgencyEditor({ agency, onChange, onRemove, onMove }) {
  const [open, setOpen] = useState(false);
  const assessments = agency.assessments;
  const setAssessments = (next) => onChange({ assessments: next });
  const ready = assessments.filter((a) => a.events.length).length;
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface p-3" data-testid="agency-editor">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-h-10 flex-1 text-left" aria-expanded={open}>
          <span className="block text-sm font-extrabold text-foreground">
            {agency.name} {agency.hidden && <span className="text-[10px] font-bold text-amber-500">HIDDEN</span>}
          </span>
          <span className="block text-[11px] text-muted-2">
            {AGENCY_LEVELS.find((l) => l.key === agency.level)?.label}
            {agency.area ? ` · ${agency.area}` : ""} · {ready ? `${ready} assessment${ready === 1 ? "" : "s"} set up` : "standards not entered"}
          </span>
        </button>
        <button type="button" className={smallBtn} onClick={() => onMove(-1)} aria-label="Move up">
          ↑
        </button>
        <button type="button" className={smallBtn} onClick={() => onMove(1)} aria-label="Move down">
          ↓
        </button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Name (plain, no logos)">
              <Text value={agency.name} onChange={(v) => onChange({ name: v })} maxLength={80} data-testid="agency-name-input" />
            </Field>
            <Field label="Type">
              <select className={inputCls} value={agency.level} onChange={(e) => onChange({ level: e.target.value })}>
                {AGENCY_LEVELS.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Area (city, county, state)">
              <Text value={agency.area} onChange={(v) => onChange({ area: v })} maxLength={60} placeholder="e.g. Laredo, TX" />
            </Field>
            <div className="space-y-1 pt-4 text-xs text-foreground-secondary">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={agency.practiceOnly} onChange={(e) => onChange({ practiceOnly: e.target.checked })} />
                Practice only
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={agency.hidden} onChange={(e) => onChange({ hidden: e.target.checked })} />
                Hidden from members
              </label>
            </div>
          </div>
          {assessments.map((a, i) => (
            <AssessmentEditor key={i} assessment={a} onChange={(p) => setAssessments(list(assessments, i, p))} onRemove={() => setAssessments(without(assessments, i))} />
          ))}
          <div className="flex flex-wrap gap-2">
            {assessments.length < LIMITS.assessments && (
              <button
                type="button"
                className={smallBtn}
                onClick={() => {
                  let key = "assessment";
                  for (let n = 2; assessments.some((x) => x.key === key); n++) key = `assessment-${n}`;
                  setAssessments([...assessments, { key, name: "Fitness test", stage: "pre-employment", scoring: "pass-fail", practiceOnly: false, events: [] }]);
                }}
                data-testid="add-assessment"
              >
                + Assessment
              </button>
            )}
            <button
              type="button"
              className={`${removeBtn} ml-auto`}
              onClick={() => {
                if (window.confirm(`Remove ${agency.name}? Members' attempts for it stay saved but won't show.`)) onRemove();
              }}
            >
              Remove agency
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function AdminSafetyPrep() {
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [newName, setNewName] = useState("");

  useEffect(() => {
    let live = true;
    authFetch("/api/admin/challenges", { cache: "no-store" })
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (!live) return;
        if (!ok) return setLoadError(body?.error || "Couldn't load.");
        const cfg = cleanSafetyConfig(body?.templates?.tests?.safety_prep || {});
        setDraft(cfg);
        setSaved(JSON.stringify(cfg));
      })
      .catch(() => live && setLoadError("Couldn't reach Kairos."));
    return () => {
      live = false;
    };
  }, []);

  if (loadError) return <p className="text-sm text-rival-red">{loadError}</p>;
  if (!draft) return <p className="text-sm text-muted-2">Loading…</p>;

  const clean = cleanSafetyConfig(draft);
  const changed = JSON.stringify(clean) !== saved;
  const set = (patch) => {
    setDraft((d) => ({ ...d, ...patch }));
    setMessage(null);
  };
  const agencies = draft.agencies;

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authFetch("/api/admin/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test-settings", key: "safety_prep", patch: { config: clean } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setMessage({ error: body.error || "Couldn't save." });
      else {
        const next = cleanSafetyConfig(body.data || clean);
        setDraft(next);
        setSaved(JSON.stringify(next));
        setMessage({ ok: "Saved. Members see it on their next load." });
      }
    } catch {
      setMessage({ error: "Couldn't reach Kairos." });
    }
    setBusy(false);
  }

  return (
    <div className="space-y-6 pb-24" data-testid="admin-safety-prep">
      <div>
        <h1 className="text-lg font-extrabold text-foreground">Safety Prep</h1>
        <p className="mt-1 text-xs text-muted">
          Agencies and their practice assessments, the Academy Readiness badges and the Step Test. Enter and verify every standard from the agency&apos;s official source;
          members see the source link and the date you verified it. Use plain names only: no logos, patches or seals.
        </p>
        <p className="mt-2 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-[11px] text-muted-2">Members see: &ldquo;{DISCLAIMER}&rdquo;</p>
        <p className="mt-2 text-[11px] text-muted-2">
          The Fitness Challenges (movement standards, the drag, carry and vest weights) are edited in{" "}
          <Link href="/admin/challenges" className="font-semibold text-rival-red">
            Challenges
          </Link>
          .
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-extrabold text-foreground">Agencies</h2>
        {agencies.map((a, i) => (
          <AgencyEditor
            key={a.key}
            agency={a}
            onChange={(p) => set({ agencies: list(agencies, i, p) })}
            onRemove={() => set({ agencies: without(agencies, i) })}
            onMove={(d) => set({ agencies: move(agencies, i, d) })}
          />
        ))}
        {agencies.length < LIMITS.agencies && (
          <div className="flex gap-2">
            <input
              className={inputCls}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New agency, e.g. a city police department"
              maxLength={80}
              data-testid="new-agency-name"
            />
            <button
              type="button"
              className="btn btn-accent-outline shrink-0 px-3"
              disabled={!newName.trim() || agencies.some((a) => a.key === slug(newName))}
              onClick={() => {
                set({ agencies: [...agencies, { key: slug(newName), name: newName.trim(), level: "local", area: "", practiceOnly: false, hidden: false, assessments: [] }] });
                setNewName("");
              }}
              data-testid="add-agency"
            >
              Add
            </button>
          </div>
        )}
      </section>

      <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="threshold-editor">
        <h2 className="text-sm font-extrabold text-foreground">Academy Readiness badge thresholds</h2>
        <p className="text-[11px] text-muted-2">Academy Ready means every standard for one followed agency; First Assessment is any logged practice test.</p>
        <div className="grid grid-cols-2 gap-2">
          {THRESHOLD_FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <MeasureInput
                measure={f.measure}
                value={draft.thresholds[f.key]}
                onChange={(v) => set({ thresholds: { ...draft.thresholds, [f.key]: v ?? draft.thresholds[f.key] } })}
                data-testid={`threshold-${f.key}`}
              />
            </Field>
          ))}
        </div>
      </section>

      <section className="space-y-2 rounded-2xl border border-border-subtle bg-surface p-3" data-testid="step-test-editor">
        <h2 className="text-sm font-extrabold text-foreground">Step Test challenge</h2>
        <p className="text-[11px] text-muted-2">The 5-minute countdown and metronome on the Step Test challenge. An agency&apos;s step test event uses its own cadence.</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Cadence (beats / min)">
            <Num value={draft.stepTest.cadence} onChange={(v) => set({ stepTest: { ...draft.stepTest, cadence: v } })} data-testid="step-cadence" />
          </Field>
          <Field label="Step height">
            <Text value={draft.stepTest.stepHeight} onChange={(v) => set({ stepTest: { ...draft.stepTest, stepHeight: v } })} maxLength={40} />
          </Field>
        </div>
        <Field label="Demo video (https)">
          <Text value={draft.stepTest.demoVideoUrl} onChange={(v) => set({ stepTest: { ...draft.stepTest, demoVideoUrl: v } })} maxLength={300} />
        </Field>
        <Field label="Instructions">
          <textarea className={`${inputCls} min-h-20`} value={draft.stepTest.instructions || ""} onChange={(e) => set({ stepTest: { ...draft.stepTest, instructions: e.target.value } })} maxLength={1000} />
        </Field>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-background/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center gap-3">
          <p className={`flex-1 text-xs ${message?.error ? "text-rival-red" : message?.ok ? "text-emerald-400" : "text-muted-2"}`} data-testid="safety-save-message">
            {message?.error || message?.ok || (changed ? "Unsaved changes" : "All saved")}
          </p>
          <button type="button" onClick={save} disabled={busy || !changed} className="btn btn-primary px-5" data-testid="safety-save">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
        {message?.error?.includes("migration") && <p className="mx-auto mt-1 max-w-md text-[11px] text-muted-2">File: supabase/migrations/{SAFETY_MIGRATION}</p>}
      </div>
    </div>
  );
}
