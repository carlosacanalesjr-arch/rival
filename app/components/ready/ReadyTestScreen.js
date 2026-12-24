"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import GuideVideo from "@/app/components/GuideVideo";
import { GroupPicker } from "@/app/components/safety/AgencyScreen";
import { usePersonalTest } from "@/app/lib/personalTestClient";
import { formatRunDay } from "@/app/lib/runningGoals";
import { formatMeasure, groupLabel, parseMeasure } from "@/app/lib/safetyPrep";
import { READY_NAME, readyMax, scoreReadyTest, scoringReady } from "@/app/lib/readyTest";

// The Kairos Ready Test (/kairos-ready, app/lib/readyTest.js): the member's latest score and
// level, the change since their last test, when to retest, the levels, the events with their
// scoring tables, the log form and their past tests.

const day = (d) => (d ? formatRunDay(d) : "");
const signed = (n) => (n > 0 ? `+${n}` : n === 0 ? "±0" : String(n));

function LevelBadges({ cfg, me }) {
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="ready-levels">
      {cfg.levels.map((l) => {
        const earned = Boolean(me.badges?.[l.key]);
        return (
          <li key={l.key} className={`rounded-2xl border p-3 ${earned ? "border-rival-red/40 bg-rival-red/10" : "border-border-subtle bg-surface"}`} data-testid={earned ? "ready-badge-earned" : "ready-badge-locked"}>
            <p className={`text-meta font-semibold ${earned ? "text-foreground" : "text-muted"}`}>
              {earned ? "🏅 " : ""}
              {l.name}
            </p>
            <p className="text-[11px] text-muted-2">{l.min != null ? `${l.min}+ of ${readyMax(cfg)}` : "Cutoff coming soon"}</p>
          </li>
        );
      })}
    </ul>
  );
}

// Totals across tests, oldest first, as bars.
function ProgressBars({ scored, max }) {
  if (scored.length < 2) return null;
  const last = scored.slice(-8);
  return (
    <div className="mt-3 flex h-28 items-end gap-1.5" aria-label="Your totals, test by test" data-testid="ready-progress-bars">
      {last.map(({ a, s }) => (
        <div key={a.id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
          <span className="text-[10px] font-semibold text-foreground-secondary">{s.total}</span>
          <div className="w-full rounded-t-md bg-rival-red/70" style={{ height: `${Math.max(4, Math.round((s.total / max) * 80))}px` }} />
          <span className="truncate text-[10px] text-muted-2">{a.date.slice(5).replace("-", "/")}</span>
        </div>
      ))}
    </div>
  );
}

function LogTestModal({ cfg, today, onClose, onSave }) {
  const [date, setDate] = useState(today);
  const [values, setValues] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const parsed = useMemo(
    () => Object.fromEntries(cfg.events.map((e) => [e.key, values[e.key] ? parseMeasure(e.measure, values[e.key]) : null])),
    [cfg.events, values]
  );
  const bad = cfg.events.filter((e) => values[e.key] && parsed[e.key] == null);
  const any = Object.values(parsed).some((v) => v != null);
  const hint = (e) => (e.measure === "time" ? "m:ss" : e.measure === "level" ? "level.shuttle, e.g. 9.4" : e.measure === "meters" ? "meters" : "reps");
  const submit = async (ev) => {
    ev.preventDefault();
    if (!any || bad.length) return;
    setSaving(true);
    setError(null);
    const r = await onSave({ date, results: Object.fromEntries(Object.entries(parsed).filter(([, v]) => v != null)) });
    if (!r.ok) {
      setError(r.error || "Couldn't save. Try again.");
      setSaving(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Log a test" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 sm:rounded-2xl" data-testid="ready-form">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Log your test</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            ✕
          </button>
        </div>
        <p className="-mt-3 text-xs text-muted-2">Enter what you did. Leave an event blank if you skipped it (it scores once you do it in a later test).</p>
        <div>
          <label className="text-xs font-medium text-muted" htmlFor="ready-date">
            Day you did it
          </label>
          <input id="ready-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground" />
        </div>
        {cfg.events.map((e) => (
          <div key={e.key}>
            <label className="text-xs font-medium text-muted" htmlFor={`ready-${e.key}`}>
              {e.label} <span className="text-muted-3">({hint(e)})</span>
            </label>
            <input
              id={`ready-${e.key}`}
              value={values[e.key] || ""}
              onChange={(ev) => setValues((s) => ({ ...s, [e.key]: ev.target.value }))}
              inputMode={e.measure === "time" || e.measure === "level" ? "decimal" : "numeric"}
              placeholder={hint(e)}
              className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3"
            />
          </div>
        ))}
        {bad.length > 0 && <p className="text-xs text-rival-red">Check: {bad.map((e) => e.label).join(", ")}.</p>}
        {error && <p className="text-center text-xs text-rival-red">{error}</p>}
        <button type="submit" disabled={!any || bad.length > 0 || saving} className="btn btn-primary w-full" data-testid="ready-save">
          {saving ? "Saving…" : "Save test"}
        </button>
      </form>
    </div>
  );
}

export default function ReadyTestScreen() {
  const router = useRouter();
  const { data, error, loading, act } = usePersonalTest("/api/kairos-ready");
  const [logging, setLogging] = useState(false);
  const [toast, setToast] = useState(null);
  const cfg = data?.config;
  const me = data?.me;
  const max = cfg ? readyMax(cfg) : 0;
  const scored = useMemo(() => (cfg && me ? me.attempts.map((a) => ({ a, s: scoreReadyTest(a.results, me.group, cfg) })) : []), [cfg, me]);
  const latest = scored.at(-1) || null;
  const previous = scored.at(-2) || null;
  const ready = cfg && me ? scoringReady(me.group, cfg) : false;
  const due = me?.nextRetest && data?.today && me.nextRetest <= data.today;

  const showToast = (t) => {
    setToast(t);
    setTimeout(() => setToast(null), 3500);
  };
  const save = async (body) => {
    const r = await act({ action: "attempt", ...body });
    if (r.ok) {
      setLogging(false);
      showToast(r.newBadges?.length ? "Saved · new level badge 🏅" : "Test saved");
    }
    return r;
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete your test from ${day(a.date)}?`)) return;
    const r = await act({ action: "delete", id: a.id });
    showToast(r.ok ? "Test deleted" : r.error);
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-28 pt-6 lg:max-w-2xl" data-testid="ready-screen">
        <button type="button" onClick={() => router.push("/challenges")} className="-ml-2 flex min-h-11 items-center gap-1 px-2 text-meta text-foreground-secondary">
          ← Challenges
        </button>
        {loading ? (
          <p className="mt-6 text-meta text-muted-2">Loading…</p>
        ) : !cfg ? (
          <p className="mt-6 text-meta text-muted-2">{error || "Couldn't load the test."}</p>
        ) : (
          <div className="mt-2 space-y-8">
            <div>
              <p className="text-label uppercase text-muted-2">Personal test · every member</p>
              <h1 className="text-heading text-foreground">{READY_NAME}</h1>
              <p className="mt-1 text-body text-muted">
                {cfg.intro ||
                  `${cfg.events.length} events, each scored out of 100, for a total out of ${max}. Retest every ${Math.round(cfg.retestDays / 30)} months to see your progress.`}
              </p>
            </div>

            <section className="rounded-3xl border border-border-subtle bg-surface p-4" data-testid="ready-status">
              {latest ? (
                <>
                  <p className="text-meta text-muted-2">Latest test · {day(latest.a.date)}</p>
                  <p className="mt-1 font-mono text-display tabular-nums text-foreground" data-testid="ready-total">
                    {latest.s.total}
                    <span className="text-body text-muted"> / {max}</span>
                  </p>
                  <p className="text-body font-semibold text-foreground-secondary" data-testid="ready-level">
                    {latest.s.level ? `${latest.s.level.name} level` : latest.s.complete ? "Below Bronze for now" : "Do every event to get a level"}
                    {previous ? (
                      <span className={latest.s.total >= previous.s.total ? " text-emerald-400" : " text-amber-300"}> · {signed(latest.s.total - previous.s.total)} since last test</span>
                    ) : null}
                  </p>
                </>
              ) : (
                <p className="text-body text-foreground-secondary">No tests yet. Do the events, then log your results.</p>
              )}
              {!ready && <p className="mt-2 text-meta text-amber-300" data-testid="ready-scoring-soon">Scoring for your group is coming soon. Your results are saved and scored as soon as it&apos;s set.</p>}
              <p className={`mt-2 text-meta ${due ? "font-semibold text-rival-red" : "text-muted"}`} data-testid="ready-retest">
                {me.nextRetest ? (due ? `Retest due (suggested ${day(me.nextRetest)})` : `Next test suggested: ${day(me.nextRetest)}`) : `Retest every ${cfg.retestDays} days to track your progress.`}
              </p>
              <button type="button" onClick={() => setLogging(true)} className="btn btn-primary mt-3 w-full" data-testid="ready-log">
                {latest ? "Log a retest" : "Log your test"}
              </button>
            </section>

            <GuideVideo url={cfg.guideVideoUrl} />

            {latest && (
              <section data-testid="ready-breakdown">
                <h2 className="text-subheading text-foreground">{previous ? "Progress since your last test" : "Your scores"}</h2>
                <ul className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
                  {latest.s.events.map((ev, i) => {
                    const before = previous?.s.events[i];
                    const diff = before && ev.points != null && before.points != null ? ev.points - before.points : null;
                    return (
                      <li key={ev.event.key} className="flex items-center gap-3 py-2.5">
                        <span className="min-w-0 flex-1">
                          <span className="block text-body font-semibold text-foreground">{ev.event.label}</span>
                          <span className="block text-meta text-muted-2">
                            {formatMeasure(ev.event.measure, ev.value)}
                            {before?.value != null ? ` (was ${formatMeasure(ev.event.measure, before.value)})` : ""}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="block font-semibold text-foreground">{ev.points != null ? `${ev.points} pts` : "—"}</span>
                          {diff != null && <span className={`block text-meta ${diff >= 0 ? "text-emerald-400" : "text-amber-300"}`}>{signed(diff)}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <ProgressBars scored={scored} max={max} />
              </section>
            )}

            <section>
              <h2 className="text-subheading text-foreground">Levels</h2>
              <p className="mb-2 mt-1 text-meta text-muted">A badge for each level you reach on a full test.</p>
              <LevelBadges cfg={cfg} me={me} />
            </section>

            <section>
              <h2 className="text-subheading text-foreground">The events</h2>
              <div className="mt-2">
                <GroupPicker me={me} act={act} />
              </div>
              <ul className="mt-2 space-y-2" data-testid="ready-events">
                {cfg.events.map((e) => {
                    const table = scoreReadyTest({}, me.group, { ...cfg, events: [e] }).events[0].table;
                    return (
                      <li key={e.key} className="rounded-2xl border border-border-subtle bg-surface p-3">
                        <p className="text-body font-semibold text-foreground">{e.label}</p>
                        {e.notes && <p className="text-meta text-muted">{e.notes}</p>}
                        {table ? (
                          <details className="mt-1 text-[11px] text-muted">
                            <summary className="cursor-pointer text-muted-2">Scoring ({groupLabel(table)})</summary>
                            <ul className="mt-1 grid grid-cols-2 gap-x-3">
                              {table.rows.map((r, i) => (
                                <li key={i} className="flex justify-between">
                                  <span>
                                    {e.better === "lower" ? "≤" : "≥"} {formatMeasure(e.measure, r.value)}
                                  </span>
                                  <span className="font-semibold text-foreground-secondary">{r.points}</span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : (
                          <p className="mt-1 text-[11px] text-muted-3">Scoring for your group coming soon</p>
                        )}
                      </li>
                    );
                  })}
              </ul>
            </section>

            {scored.length > 0 && (
              <section>
                <h2 className="text-subheading text-foreground">Your tests</h2>
                <ul className="mt-2 space-y-2" data-testid="ready-history">
                  {[...scored].reverse().map(({ a, s }) => (
                    <li key={a.id} className="rounded-xl border border-border-subtle bg-surface p-3 text-meta">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          {day(a.date)} · {s.total} / {max}
                          {s.level ? ` · ${s.level.name}` : ""}
                        </span>
                        <button type="button" onClick={() => remove(a)} className="min-h-8 px-2 text-muted-2 hover:text-rival-red">
                          Delete
                        </button>
                      </div>
                      <p className="text-muted-2">
                        {s.events
                          .filter((ev) => ev.value != null)
                          .map((ev) => `${ev.event.label}: ${formatMeasure(ev.event.measure, ev.value)}${ev.points != null ? ` (${ev.points})` : ""}`)
                          .join(" · ")}
                      </p>
                    </li>
                  ))}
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
      {logging && cfg && <LogTestModal cfg={cfg} today={data.today} onClose={() => setLogging(false)} onSave={save} />}
      <BottomNav wide />
    </div>
  );
}
