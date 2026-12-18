"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { MAX_ACTIVE_EVENTS, RECOVERY_DAY_NOTE, taperTypeLabel } from "@/app/lib/taper/taperConfig";
import {
  activeEvents,
  addDays,
  adjustmentDetail,
  buildSchedule,
  daysBetween,
  eventLabel,
  formatDate,
  partialTaperMessage,
} from "@/app/lib/taper/taperPlan";
import { useMemberEvents, useToday } from "@/app/lib/taper/eventsStore";
import EventSheet, { AddToCalendar, activePrograms } from "@/app/components/taper/EventSheet";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const monthOf = (iso) => iso.slice(0, 7);
function shiftMonth(month, n) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const monthTitle = (month) =>
  new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

// The month's cells, Sunday first: null for padding, else "YYYY-MM-DD".
function monthCells(month) {
  const first = `${month}-01`;
  const lead = new Date(`${first}T12:00:00Z`).getUTCDay();
  const cells = Array(lead).fill(null);
  for (let d = first; monthOf(d) === month; d = addDays(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  return cells;
}

// Everything that happens on each date: { events, effects: [{kind, event, ...}], workouts: [{program, session}] }.
function buildDays(plans, events) {
  const days = new Map();
  const at = (iso) => {
    if (!days.has(iso)) days.set(iso, { events: [], effects: [], workouts: [] });
    return days.get(iso);
  };
  for (const e of events) at(e.date).events.push(e);
  for (const { program, schedule } of plans) {
    for (const [iso, effect] of schedule.days) {
      const day = at(iso);
      if (effect.kind !== "event" && !day.effects.some((x) => x.kind === effect.kind && x.event.id === effect.event.id)) {
        day.effects.push({ ...effect, program });
      }
    }
    for (const session of schedule.sessions) at(session.date).workouts.push({ program, session });
  }
  return days;
}

const TONE = {
  event: "bg-rival-red text-white",
  taper: "bg-amber-500/20 text-foreground",
  light: "bg-amber-500/35 text-foreground",
  recovery: "bg-emerald-500/20 text-foreground",
  rest: "bg-emerald-500/20 text-foreground",
};

function cellTone(info) {
  if (!info) return "";
  if (info.events.length) return TONE.event;
  const kinds = info.effects.map((e) => e.kind);
  for (const k of ["recovery", "rest", "light", "taper"]) if (kinds.includes(k)) return TONE[k];
  return "";
}

function effectText(effect, rules) {
  const name = eventLabel(effect.event);
  if (effect.kind === "recovery") return `Recovery day ${effect.day} of ${rules.recoveryDays} after ${name}. ${RECOVERY_DAY_NOTE}`;
  if (effect.kind === "rest") return `Rest before ${name}.`;
  if (effect.kind === "light") return `Light day before ${name}.`;
  return `Taper week ${effect.week} of ${effect.weeks} for ${name}: ${effect.reduction}% less ${rules.volumeBasis === "mileage" ? "mileage" : "volume"}.`;
}

// /calendar: the member's events, taper and recovery days, and their program workouts by date.
export default function CalendarScreen() {
  const router = useRouter();
  const { user, initializing } = useAuth();
  const { programs } = usePrograms();
  const { ready, events, allRules, storage } = useMemberEvents();
  const today = useToday();
  const [month, setMonth] = useState(null);
  const [selected, setSelected] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [calendarFor, setCalendarFor] = useState(null);

  const header = (
    <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
      <button onClick={() => router.back()} aria-label="Back" className="text-foreground-secondary hover:text-foreground">
        <BackIcon />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-base font-bold text-foreground">My calendar</h1>
    </header>
  );

  if (initializing || !today) return <div className="min-h-screen bg-background">{header}</div>;
  if (!user) {
    return (
      <div className="min-h-screen bg-background">
        {header}
        <div className="mx-auto max-w-md p-6 text-center">
          <p className="text-sm text-muted">Sign in to see your events and training calendar.</p>
          <Link href="/login" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-rival-red px-5 text-sm font-bold text-white">
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  const shownMonth = month || monthOf(today);
  const day = selected || today;
  const plans = activePrograms(programs).map((program) => ({ program, schedule: buildSchedule({ program, events, allRules, today }) }));
  const days = buildDays(plans, events);
  const upcoming = activeEvents(events, today, allRules);
  const info = days.get(day);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {header}
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-24 pt-4">
        <section data-testid="upcoming-events">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Your events</h2>
            {upcoming.length < MAX_ACTIVE_EVENTS && ready && (
              <button type="button" onClick={() => setSheet({})} className="text-xs font-bold text-rival-red" data-testid="calendar-add-event">
                + Add an event
              </button>
            )}
          </div>
          {!ready && <p className="mt-2 text-xs text-muted-2">Loading…</p>}
          {ready && upcoming.length === 0 && (
            <p className="mt-2 text-xs text-muted-2">
              No events yet. Add a race or meet (or tap &quot;I&apos;m competing&quot; on an event in Explore) and your program tapers for it.
            </p>
          )}
          {upcoming.map((e) => {
            const program = programs.find((p) => p.id === e.programId);
            const until = daysBetween(today, e.date);
            const partial = e.programId ? partialTaperMessage(e, allRules, today) : null;
            return (
              <div key={e.id} className="mt-2 rounded-xl border border-border-subtle bg-surface p-3">
                <div className="flex items-start justify-between gap-3">
                  <button type="button" onClick={() => { setMonth(monthOf(e.date)); setSelected(e.date); }} className="min-w-0 text-left">
                    <p className="truncate text-sm font-bold text-foreground">{eventLabel(e)}</p>
                    <p className="text-xs text-muted">
                      {taperTypeLabel(e.type)} · {formatDate(e.date, { today })}
                      {until > 0 ? ` · in ${until} day${until === 1 ? "" : "s"}` : until === 0 ? " · today" : " · recovering"}
                    </p>
                    <p className="text-[11px] text-muted-2">{program ? `Tapers your ${program.title} program` : "Calendar only (no program)"}</p>
                  </button>
                  <button type="button" onClick={() => setSheet(e)} className="shrink-0 text-xs font-bold text-rival-red">
                    Edit
                  </button>
                </div>
                {partial && until > 0 && <p className="mt-1.5 text-[11px] text-amber-400">{partial}</p>}
                {calendarFor === e.id ? (
                  <AddToCalendar event={e} />
                ) : (
                  <button type="button" onClick={() => setCalendarFor(e.id)} className="mt-1.5 text-[11px] font-semibold text-muted hover:text-foreground">
                    Add to my calendar
                  </button>
                )}
              </div>
            );
          })}
          {storage === "local" && ready && (
            <p className="mt-2 text-[11px] text-muted-3">Events are saved on this device for now.</p>
          )}
        </section>

        <section className="mt-6">
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setMonth(shiftMonth(shownMonth, -1))} aria-label="Previous month" className="h-10 w-10 text-lg text-muted hover:text-foreground">
              ‹
            </button>
            <h2 className="text-sm font-bold text-foreground" data-testid="month-title">
              {monthTitle(shownMonth)}
            </h2>
            <button type="button" onClick={() => setMonth(shiftMonth(shownMonth, 1))} aria-label="Next month" className="h-10 w-10 text-lg text-muted hover:text-foreground">
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center" data-testid="calendar-grid">
            {WEEKDAYS.map((w, i) => (
              <span key={i} className="py-1 text-[10px] font-bold text-muted-3">
                {w}
              </span>
            ))}
            {monthCells(shownMonth).map((iso, i) => {
              if (!iso) return <span key={i} />;
              const cell = days.get(iso);
              const workouts = cell?.workouts.length || 0;
              const adjusted = cell?.workouts.some((w) => w.session.adjustment);
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelected(iso)}
                  data-date={iso}
                  className={`relative flex aspect-square flex-col items-center justify-center rounded-lg text-xs font-semibold ${cellTone(cell)} ${
                    iso === day ? "ring-2 ring-foreground" : ""
                  } ${iso === today ? "underline" : ""} ${iso < today && !cell?.events.length ? "text-muted-3" : "text-foreground"}`}
                >
                  {Number(iso.slice(8))}
                  {workouts > 0 && (
                    <span className="absolute bottom-1 flex gap-0.5">
                      {Array.from({ length: Math.min(workouts, 3) }).map((_, j) => (
                        <span key={j} className={`h-1 w-1 rounded-full ${adjusted ? "bg-amber-400" : "bg-rival-red"}`} />
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-2">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-rival-red" />Event</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-amber-500/50" />Taper / deload</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-500/40" />Recovery</span>
            <span><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-rival-red" />Workout</span>
          </div>
          <p className="mt-1 text-[10px] text-muted-3">Workouts are planned from today at your program&apos;s pace; skipping a day moves the rest later.</p>
        </section>

        <section className="mt-5 rounded-2xl border border-border-subtle bg-surface p-4" data-testid="day-detail">
          <h3 className="text-sm font-bold text-foreground">{formatDate(day, { today })}{day === today ? " · Today" : ""}</h3>
          {!info || (!info.events.length && !info.effects.length && !info.workouts.length) ? (
            <p className="mt-1 text-xs text-muted-2">{day < today ? "Nothing planned (past days aren't shown)." : "Rest day. Nothing planned."}</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {info.events.map((e) => (
                <li key={e.id} className="text-sm font-bold text-rival-red">
                  🏁 {eventLabel(e)}
                  {e.location ? <span className="font-normal text-muted"> · {e.location}</span> : null}
                </li>
              ))}
              {info.effects.map((effect, i) => (
                <li key={i} className="text-xs text-foreground-secondary">
                  {effectText(effect, allRules[effect.event.type])}
                </li>
              ))}
              {info.workouts.map(({ program, session }) => (
                <li key={`${program.id}:${session.week}:${session.day}`}>
                  <Link href={`/programs/${program.id}/train`} className="block rounded-xl border border-border-subtle bg-background p-2.5 hover:border-rival-red/40">
                    <p className="text-sm font-semibold text-foreground">
                      {program.title} · Week {session.week}, Day {session.day}
                    </p>
                    <p className="text-[11px] text-muted-2">{session.label}</p>
                    {session.adjustment && <p className="mt-0.5 text-[11px] font-semibold text-amber-400">{adjustmentDetail(session.adjustment)}</p>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {sheet && <EventSheet initial={sheet} onClose={() => setSheet(null)} />}
    </div>
  );
}
