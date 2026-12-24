"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import CategoryIcon, { AlertIcon } from "@/app/components/CategoryIcon";
import StepTestTimer from "@/app/components/safety/StepTestTimer";
import GuideVideo from "@/app/components/GuideVideo";
import { Disclaimer } from "@/app/components/safety/SafetyPrepHub";
import { useSafetyPrep } from "@/app/lib/safetyClient";
import { challengeToday, formatRunDay } from "@/app/lib/runningGoals";
import {
  AGENCY_LEVELS,
  LOADED_SAFETY_NOTE,
  SCORING,
  STAGES,
  SEX_LABEL,
  agencyMet,
  exerciseFor,
  formatClock,
  formatMeasure,
  groupLabel,
  meets,
  parseMeasure,
  scoreAttempt,
} from "@/app/lib/safetyPrep";

// One agency's practice assessments (/safety-prep/<agency>): the source and when it was last
// verified, each event's standard for the member's group, their best against it, the practice
// test form (with the step test timer), and their attempts.
const label = (list, key) => list.find((x) => x.key === key)?.label || "";
const sign = (better) => (better === "lower" ? "≤" : "≥");

function standardText(event, value) {
  if (event.measure === "pass") return "Complete it";
  return `${sign(event.better)} ${formatMeasure(event.measure, value)}`;
}

// How far from the standard: "4 more reps", "0:25 faster".
function gapText(event, best, standard) {
  if (best == null || standard == null || meets(event.better, best, standard) || event.measure === "pass") return null;
  const diff = Math.abs(standard - best);
  if (event.measure === "time") return event.better === "lower" ? `${formatClock(diff)} faster to go` : `${formatClock(diff)} longer to go`;
  if (event.measure === "level") return `${Math.floor(standard / 100) - Math.floor(best / 100) || "<1"} level(s) to go`;
  return `${diff.toLocaleString("en-US")} more ${event.measure === "meters" ? "m" : "reps"} to go`;
}

function dayLabel(day) {
  if (!day) return "";
  return formatRunDay(day);
}

export function GroupPicker({ me, act }) {
  const [open, setOpen] = useState(false);
  const [sex, setSex] = useState(me.group?.sex || "male");
  const [age, setAge] = useState(me.group?.age ? String(me.group.age) : "");
  const [error, setError] = useState(null);
  const g = me.group;
  const save = async () => {
    const r = await act({ action: "group", sex, age: Number(age) });
    if (!r.ok) return setError(r.error);
    setOpen(false);
  };
  return (
    <div className="rounded-2xl border border-border-subtle bg-surface p-3 text-meta" data-testid="standards-group">
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted">
          Standards for:{" "}
          <span className="font-semibold text-foreground">{g ? `${SEX_LABEL[g.sex] || "—"}${g.age != null ? `, age ${g.age}` : ""}` : "not set"}</span>
          {g && !me.savedGroup && <span className="text-muted-2"> (from your profile)</span>}
        </p>
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-h-9 px-2 font-semibold text-rival-red">
          {open ? "Cancel" : "Change"}
        </button>
      </div>
      {!g && !open && <p className="mt-1 text-muted-2">Set your gender and age to see the standards that apply to you.</p>}
      {open && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-muted-2">Gender</span>
            <select value={sex} onChange={(e) => setSex(e.target.value)} className="min-h-10 rounded-xl border border-border-subtle bg-background px-2 text-foreground">
              <option value="male">Men</option>
              <option value="female">Women</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-2">Age</span>
            <input inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} className="min-h-10 w-20 rounded-xl border border-border-subtle bg-background px-2 text-foreground" />
          </label>
          <button type="button" onClick={save} className="btn btn-primary min-h-10 px-4">
            Save
          </button>
          {me.savedGroup && (
            <button type="button" onClick={() => act({ action: "group", clear: true }).then(() => setOpen(false))} className="min-h-10 px-2 text-muted">
              Use my profile
            </button>
          )}
          {error && <p className="w-full text-rival-red">{error}</p>}
        </div>
      )}
    </div>
  );
}

function EventFacts({ event }) {
  const facts = [
    event.timeLimitSeconds ? `Time limit ${formatClock(event.timeLimitSeconds)}` : null,
    event.restSeconds != null ? `Rest after ${formatClock(event.restSeconds)}` : null,
    event.cadence ? `Cadence ${event.cadence}/min` : null,
    event.stepHeight ? `Step ${event.stepHeight}` : null,
    event.weight ? `Weight ${event.weight}` : null,
    event.equipment || null,
  ].filter(Boolean);
  return facts.length ? <span className="block text-[11px] text-muted-2">{facts.join(" · ")}</span> : null;
}

function PointsTable({ table, event }) {
  return (
    <details className="mt-1 text-[11px] text-muted">
      <summary className="cursor-pointer text-muted-2">Points table ({groupLabel(table)})</summary>
      <ul className="mt-1 grid grid-cols-2 gap-x-3">
        {table.rows.map((r, i) => (
          <li key={i} className="flex justify-between">
            <span>{standardText(event, r.value)}</span>
            <span className="font-semibold text-foreground-secondary">{r.points} pts</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function AssessmentCard({ agency, assessment, me, onLog, onDelete }) {
  const attempts = me.attempts.filter((t) => t.agency === agency.key && t.assessment === assessment.key);
  const scored = attempts.map((t) => ({ t, s: scoreAttempt(assessment, t.results, me.group) }));
  const passed = scored.filter((x) => x.s.passed).pop();
  const points = assessment.scoring === "points";
  const bestTotal = points && scored.length ? Math.max(...scored.map((x) => x.s.total)) : null;
  // The member's best per event (across this assessment's attempts).
  const best = (e) => {
    const vals = attempts.map((t) => t.results?.[e.key]).filter((v) => v != null);
    if (!vals.length) return null;
    return vals.reduce((b, v) => (meets(e.better, v, b) ? v : b));
  };
  const hasEvents = assessment.events.length > 0;
  return (
    <section className="space-y-3 rounded-3xl border border-border-subtle bg-surface p-4" data-testid="assessment">
      <div>
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-subheading text-foreground">{assessment.name}</h3>
          <span className="rounded-full bg-surface-raised px-2 py-0.5 text-label text-muted">{label(STAGES, assessment.stage)}</span>
          {(assessment.practiceOnly || agency.practiceOnly) && <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-label text-amber-300">Practice only</span>}
        </div>
        <p className="mt-1 text-meta text-muted-2">
          {label(SCORING, assessment.scoring)}
          {points && assessment.passPoints != null ? ` · ${assessment.passPoints} points to pass` : ""}
        </p>
        <p className="mt-1 text-meta text-muted" data-testid="assessment-source">
          {assessment.sourceUrl ? (
            <a href={assessment.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-rival-red">
              {assessment.sourceName || "Official source"} ↗
            </a>
          ) : (
            "Official source not added yet"
          )}
          {" · "}
          {assessment.lastVerified ? `Last verified ${dayLabel(assessment.lastVerified)}` : "Not verified yet"}
        </p>
        {assessment.notes && <p className="mt-2 whitespace-pre-line text-meta text-foreground-secondary">{assessment.notes}</p>}
      </div>
      <GuideVideo url={assessment.guideVideoUrl} />

      {!hasEvents ? (
        <p className="rounded-xl border border-dashed border-border-subtle px-3 py-4 text-center text-meta text-muted-2">Standards coming soon.</p>
      ) : (
        <>
          <ul className="divide-y divide-border-subtle border-y border-border-subtle" data-testid="assessment-events">
            {assessment.events.map((e) => {
              const b = best(e);
              const r = scoreAssessmentEvent(assessment, e, b, me.group);
              return (
                <li key={e.key} className="flex items-start gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-foreground">{e.label}</span>
                    <EventFacts event={e} />
                    {points ? (
                      r.table ? <PointsTable table={r.table} event={e} /> : <span className="block text-meta text-muted-3">No points table for your group yet</span>
                    ) : (
                      <span className="block text-meta text-muted">
                        Standard: {r.standard != null ? standardText(e, r.standard) : <span className="text-muted-3">not set for your group yet</span>}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-meta text-muted-2">Your best</span>
                    <span className="block text-body font-semibold text-foreground" data-testid="event-best">
                      {formatMeasure(e.measure, b)}
                    </span>
                    {r.met === true && <span className="block text-meta text-emerald-400">{points ? `${r.points} pts ✓` : "Met ✓"}</span>}
                    {r.met === false && <span className="block text-meta text-amber-300">{points ? `${r.points} pts` : gapText(e, b, r.standard) || "Not yet"}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-meta" data-testid="assessment-status">
            {passed ? (
              <span className="font-semibold text-emerald-400">Passed on {dayLabel(passed.t.date)} ✓</span>
            ) : attempts.length ? (
              <span className="text-muted">Not passed yet{points && bestTotal != null ? ` · best total ${bestTotal}${assessment.passPoints != null ? ` of ${assessment.passPoints} needed` : ""}` : ""}.</span>
            ) : (
              <span className="text-muted">No practice tests logged yet.</span>
            )}
          </p>
          <button type="button" onClick={() => onLog(assessment)} className="btn btn-primary w-full" data-testid="log-practice">
            Log practice test
          </button>
          {attempts.length > 0 && (
            <details className="text-meta">
              <summary className="cursor-pointer text-muted">Your attempts ({attempts.length})</summary>
              <ul className="mt-2 space-y-2" data-testid="attempts">
                {[...scored].reverse().map(({ t, s }) => (
                  <li key={t.id} className="rounded-xl bg-background p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {dayLabel(t.date)} · {s.passed ? "Passed ✓" : s.ready ? "Not passed" : "Logged"}
                        {points ? ` · ${s.total} pts` : ""}
                      </span>
                      <button type="button" onClick={() => onDelete(t)} className="min-h-8 px-2 text-muted-2 hover:text-rival-red">
                        Delete
                      </button>
                    </div>
                    <p className="text-muted-2">
                      {assessment.events
                        .filter((e) => t.results?.[e.key] != null)
                        .map((e) => `${e.label}: ${formatMeasure(e.measure, t.results[e.key])}`)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      <Disclaimer />
    </section>
  );
}

// One event's standard and result for the card (the same rules as scoreAttempt).
function scoreAssessmentEvent(assessment, e, value, group) {
  return scoreAttempt({ ...assessment, events: [e] }, { [e.key]: value }, group).events[0];
}

function inputHint(e) {
  if (e.measure === "time") return "m:ss";
  if (e.measure === "level") return "level.shuttle, e.g. 9.4";
  if (e.measure === "meters") return "meters";
  return "reps";
}

function LogPracticeModal({ agency, assessment, onClose, onSave }) {
  const today = challengeToday();
  const [date, setDate] = useState(today);
  const [values, setValues] = useState({});
  const [timerFor, setTimerFor] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const parsed = useMemo(
    () => Object.fromEntries(assessment.events.map((e) => [e.key, values[e.key] == null || values[e.key] === "" ? null : parseMeasure(e.measure, values[e.key])])),
    [assessment.events, values]
  );
  const bad = assessment.events.filter((e) => values[e.key] != null && values[e.key] !== "" && parsed[e.key] == null);
  const any = Object.values(parsed).some((v) => v != null);
  const loaded = agency.practiceOnly || assessment.events.some((e) => exerciseFor(e.exercise)?.loaded);
  const set = (key, v) => setValues((s) => ({ ...s, [key]: v }));

  const submit = async (ev) => {
    ev.preventDefault();
    if (!any || bad.length) return;
    setSaving(true);
    setError(null);
    const results = Object.fromEntries(Object.entries(parsed).filter(([, v]) => v != null));
    const r = await onSave({ date, results });
    if (!r.ok) {
      setError(r.error || "Couldn't save. Try again.");
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Log a practice test" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 sm:rounded-2xl" data-testid="practice-form">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Log practice test</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-foreground">
            ✕
          </button>
        </div>
        <p className="-mt-3 text-xs text-muted-2">
          {agency.name} · {assessment.name}. Self-reported: enter what you did. Leave an event blank if you skipped it.
        </p>
        {loaded && (
          <p className="flex items-start gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-meta text-amber-200" data-testid="loaded-safety-note">
            <AlertIcon size={12} className="mt-px text-amber-400" />
            {LOADED_SAFETY_NOTE}
          </p>
        )}
        <div>
          <label className="text-xs font-medium text-muted" htmlFor="practice-date">
            Day you did it
          </label>
          <input id="practice-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground" />
        </div>
        {assessment.events.map((e) => {
          const paced = exerciseFor(e.exercise)?.paced;
          return (
            <div key={e.key}>
              <label className="text-xs font-medium text-muted" htmlFor={`ev-${e.key}`}>
                {e.label} <span className="text-muted-3">({e.measure === "pass" ? "completed?" : inputHint(e)})</span>
              </label>
              {e.measure === "pass" ? (
                <div className="mt-1.5 flex gap-2">
                  {[
                    ["1", "Completed"],
                    ["0", "Not completed"],
                  ].map(([v, t]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => set(e.key, v)}
                      aria-pressed={values[e.key] === v}
                      className={`min-h-10 flex-1 rounded-xl border text-meta font-semibold ${values[e.key] === v ? "border-rival-red bg-rival-red text-white" : "border-border-subtle text-muted"}`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  id={`ev-${e.key}`}
                  value={values[e.key] || ""}
                  onChange={(ev) => set(e.key, ev.target.value)}
                  inputMode={e.measure === "time" || e.measure === "level" ? "decimal" : "numeric"}
                  placeholder={inputHint(e)}
                  className="mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3"
                />
              )}
              {paced && (
                <button type="button" onClick={() => setTimerFor(timerFor === e.key ? null : e.key)} className="mt-1 min-h-9 text-meta font-semibold text-rival-red" data-testid="use-timer">
                  {timerFor === e.key ? "Hide the timer" : "Use the timer and metronome"}
                </button>
              )}
              {timerFor === e.key && (
                <div className="mt-2">
                  <StepTestTimer
                    seconds={e.timeLimitSeconds || (e.exercise === "stair-climb" ? 180 : 300)}
                    cadence={e.cadence}
                    stepHeight={e.stepHeight}
                    instructions={e.notes}
                    demoVideoUrl={e.demoVideoUrl}
                    onFinish={(kept) => set(e.key, e.measure === "pass" ? (kept >= (e.timeLimitSeconds || 0) ? "1" : "0") : formatClock(kept))}
                  />
                </div>
              )}
            </div>
          );
        })}
        {bad.length > 0 && <p className="text-xs text-rival-red">Check: {bad.map((e) => e.label).join(", ")}.</p>}
        {error && <p className="text-center text-xs text-rival-red">{error}</p>}
        <button type="submit" disabled={!any || bad.length > 0 || saving} className="btn btn-primary w-full">
          {saving ? "Saving…" : "Save practice test"}
        </button>
      </form>
    </div>
  );
}

export default function AgencyScreen({ agencyKey }) {
  const router = useRouter();
  const { config, me, error, loading, act } = useSafetyPrep();
  const [logging, setLogging] = useState(null);
  const [toast, setToast] = useState(null);
  const agency = config?.agencies.find((a) => a.key === agencyKey) || null;
  const following = me?.following.includes(agencyKey);
  const met = agency && me ? agencyMet(agency, me.attempts, me.group) : false;
  const loaded = agency && (agency.practiceOnly || agency.assessments.some((a) => a.events.some((e) => exerciseFor(e.exercise)?.loaded)));

  const showToast = (t) => {
    setToast(t);
    setTimeout(() => setToast(null), 3500);
  };
  const save = async (body) => {
    const r = await act({ action: "attempt", agency: agency.key, assessment: logging.key, ...body });
    if (r.ok) {
      setLogging(null);
      showToast(r.newBadges?.length ? `Saved · new badge${r.newBadges.length > 1 ? "s" : ""} 🏅` : "Practice test saved");
    }
    return r;
  };
  const remove = async (t) => {
    if (!window.confirm("Delete this attempt?")) return;
    const r = await act({ action: "delete", id: t.id });
    showToast(r.ok ? "Attempt deleted" : r.error);
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-28 pt-6 lg:max-w-2xl" data-testid="agency-screen">
        <button type="button" onClick={() => router.push("/challenges/safety-prep")} className="-ml-2 flex min-h-11 items-center gap-1 px-2 text-meta text-foreground-secondary">
          ← Safety Prep
        </button>
        {loading ? (
          <p className="mt-6 text-meta text-muted-2">Loading…</p>
        ) : !agency ? (
          <p className="mt-6 text-meta text-muted-2">{error || "That agency isn't listed."}</p>
        ) : (
          <div className="mt-2 space-y-5">
            <div className="flex items-start gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-rival-red/10 text-rival-red">
                <CategoryIcon category="Safety Prep" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <h1 className="text-heading text-foreground" data-testid="agency-name">
                  {agency.name}
                </h1>
                <p className="text-meta text-muted-2">{[label(AGENCY_LEVELS, agency.level), agency.area, agency.practiceOnly ? "Practice only" : null].filter(Boolean).join(" · ")}</p>
                {met && <p className="mt-1 text-meta font-semibold text-emerald-400">You meet every standard ✓</p>}
              </div>
              <button
                type="button"
                onClick={() => act({ action: "follow", agency: agency.key, on: !following })}
                aria-pressed={Boolean(following)}
                className={`min-h-9 shrink-0 rounded-full border px-3 text-meta font-semibold ${following ? "border-rival-red bg-rival-red text-white" : "border-border-subtle text-foreground-secondary"}`}
              >
                {following ? "Following" : "Follow"}
              </button>
            </div>
            {loaded && (
              <p className="flex items-start gap-2 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-meta text-amber-200" data-testid="loaded-safety-note">
                <AlertIcon size={14} className="mt-0.5 text-amber-400" />
                {LOADED_SAFETY_NOTE}
              </p>
            )}
            <GroupPicker me={me} act={act} />
            {agency.assessments.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border-subtle px-4 py-6 text-center text-meta text-muted-2">Assessments coming soon.</p>
            ) : (
              agency.assessments.map((a) => <AssessmentCard key={a.key} agency={agency} assessment={a} me={me} onLog={setLogging} onDelete={remove} />)
            )}
          </div>
        )}
      </main>
      {toast && (
        <div role="status" className="fixed bottom-28 left-1/2 z-40 w-max max-w-[90vw] -translate-x-1/2 rounded-full bg-rival-red px-5 py-2.5 text-center text-meta font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
      {logging && agency && <LogPracticeModal agency={agency} assessment={logging} onClose={() => setLogging(null)} onSave={save} />}
      <BottomNav wide />
    </div>
  );
}
