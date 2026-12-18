"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/lib/AuthContext";
import { authFetch } from "@/app/lib/authFetch";
import { MAX_ACTIVE_EVENTS, RECOVERY_DAY_NOTE, canUseTaperNote, describeRules, taperTypeLabel } from "@/app/lib/taper/taperConfig";
import { activeEvents, daysBetween, eventLabel, formatDate, localToday, partialTaperMessage } from "@/app/lib/taper/taperPlan";
import { saveCoachNote, useMemberEvents } from "@/app/lib/taper/eventsStore";
import { AddToCalendar } from "@/app/components/taper/EventSheet";

// What the AI note was written for: a changed event, level or week asks for a new one.
const noteKey = (event, program) => [event.type, event.date, program.id, program.enrolledLevel || "", program.currentWeek || 0].join("|");

// Optional: a short personal note about the taper from Claude (Admin switch: TAPER_AI_NOTE in
// app/lib/taper/taperConfig.js). Sends only the event type, its date and the program.
function TaperNote({ event, program }) {
  const [status, setStatus] = useState(null); // GET /api/taper-note
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const key = noteKey(event, program);
  const note = event.coachNoteKey === key ? event.coachNote : null;

  useEffect(() => {
    let live = true;
    authFetch("/api/taper-note")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, []);

  if (note) {
    return (
      <div className="mt-3 rounded-xl border border-border-subtle bg-background p-3" data-testid="taper-note">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted-2">From your coach</p>
        <p className="mt-1 whitespace-pre-line text-sm text-foreground-secondary">{note}</p>
      </div>
    );
  }
  if (!status?.enabled) return null;
  if (!status.configured) return <p className="mt-3 text-[11px] text-muted-3">Coach notes aren&apos;t set up yet.</p>;

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch("/api/taper-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: event.type,
          eventDate: event.date,
          programId: program.id,
          level: program.enrolledLevel || null,
          currentWeek: program.currentWeek || 1,
          today: localToday(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.note) {
        setError(body.error || "Couldn't get a note right now. Try again.");
        if (typeof body.remaining === "number") setStatus((s) => ({ ...s, remaining: body.remaining }));
      } else {
        await saveCoachNote(event.id, body.note, key);
        setStatus((s) => ({ ...s, remaining: body.remaining ?? s.remaining }));
      }
    } catch {
      setError("Couldn't get a note right now. Try again.");
    }
    setBusy(false);
  };

  const out = !status.unlimited && status.remaining === 0;
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={ask}
        disabled={busy || out}
        className="min-h-10 w-full rounded-full border border-rival-red/50 text-xs font-bold text-rival-red disabled:opacity-50"
      >
        {busy ? "Writing your note…" : "Get a coach note about this taper"}
      </button>
      <p className="mt-1 text-center text-[10px] text-muted-3">
        {out ? "You've used this month's notes. More next month." : status.unlimited ? "Trainer account: no monthly limit." : `${status.remaining} left this month`}
      </p>
      {error && <p className="mt-1 text-center text-xs text-rival-red">{error}</p>}
    </div>
  );
}

// What today is for this event, e.g. "Taper week 1 of 2" or "Recovery day 3 of 7".
function todayLine(event, effect, rules) {
  if (!effect || effect.event.id !== event.id) return null;
  if (effect.kind === "event") return "Event day. Go get it!";
  if (effect.kind === "recovery") return `Recovery day ${effect.day} of ${rules.recoveryDays}. ${RECOVERY_DAY_NOTE}`;
  if (effect.kind === "rest") return "Rest day before your event.";
  if (effect.kind === "light") return "Light day before your event.";
  return `Taper week ${effect.week} of ${effect.weeks}: ${effect.reduction}% less ${rules.volumeBasis === "mileage" ? "mileage" : "volume"}.`;
}

// The top of the training screen: this program's events, what today is for them, and the way to
// add one. `schedule` is buildSchedule(...) for this program.
export default function ProgramEvents({ program, schedule, today, onAdd, onEdit }) {
  const { user } = useAuth();
  const { ready, events, allRules } = useMemberEvents();
  const [calendarFor, setCalendarFor] = useState(null);
  if (!user || !ready || !today) return null;

  const active = activeEvents(events, today, allRules);
  const mine = active.filter((e) => e.programId === program.id);
  const todayEffect = schedule?.days.get(today) || null;
  const nextSession = schedule?.sessions[0];
  const blockedToday = todayEffect && ["event", "recovery", "rest"].includes(todayEffect.kind);
  const canAdd = active.length < MAX_ACTIVE_EVENTS;

  return (
    <section className="mx-auto w-full max-w-md px-4 pb-2" data-testid="program-events">
      {mine.map((event) => {
        const rules = allRules[event.type];
        const days = daysBetween(today, event.date);
        const line = todayLine(event, todayEffect, rules);
        const partial = partialTaperMessage(event, allRules, today);
        return (
          <div key={event.id} className="mb-2 rounded-2xl border border-rival-red/30 bg-rival-red/5 p-3" data-testid="event-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-foreground">{eventLabel(event)}</p>
                <p className="text-xs text-muted">
                  {taperTypeLabel(event.type)} · {formatDate(event.date, { today })}
                  {days > 0 ? ` · in ${days} day${days === 1 ? "" : "s"}` : days === 0 ? " · today" : ""}
                </p>
              </div>
              <button type="button" onClick={() => onEdit(event)} className="shrink-0 text-xs font-bold text-rival-red">
                Edit
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-muted-2">{describeRules(rules)}</p>
            {line && <p className="mt-1.5 text-xs font-semibold text-foreground-secondary">{line}</p>}
            {partial && days > 0 && <p className="mt-1.5 text-[11px] text-amber-400">{partial}</p>}
            {calendarFor === event.id ? (
              <AddToCalendar event={event} />
            ) : (
              <button type="button" onClick={() => setCalendarFor(event.id)} className="mt-2 text-[11px] font-semibold text-muted hover:text-foreground">
                Add to my calendar
              </button>
            )}
            <TaperNote event={event} program={program} />
          </div>
        );
      })}

      {blockedToday && nextSession && (
        <p className="mb-2 rounded-xl border border-border-subtle bg-surface p-3 text-xs text-muted" data-testid="resume-note">
          No program workout today. You pick up with Week {nextSession.week}, Day {nextSession.day} on{" "}
          <b className="text-foreground">{formatDate(nextSession.date, { today })}</b>.
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        {canAdd ? (
          <button type="button" onClick={onAdd} className="text-xs font-bold text-rival-red" data-testid="add-event">
            + Add an event (race or meet)
          </button>
        ) : (
          <p className="text-[11px] text-muted-2">You have {MAX_ACTIVE_EVENTS} events, the most at a time.</p>
        )}
        <Link href="/calendar" className="text-xs font-semibold text-muted hover:text-foreground">
          My calendar →
        </Link>
      </div>
    </section>
  );
}
