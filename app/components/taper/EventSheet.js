"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/lib/AuthContext";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { TAPER_EVENT_TYPES, MAX_DAYS_AHEAD, describeRules, taperTypeLabel } from "@/app/lib/taper/taperConfig";
import { addDays, eventLabel, formatDate, partialTaperMessage } from "@/app/lib/taper/taperPlan";
import { removeMemberEvent, saveMemberEvent, useMemberEvents, useToday, validateEvent } from "@/app/lib/taper/eventsStore";
import { downloadIcs, googleCalendarUrl } from "@/app/lib/taper/calendarExport";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-border-subtle bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none";
const labelClass = "mt-4 block text-xs font-semibold uppercase tracking-wide text-muted-2";

// The programs a member can tie an event to: the ones they're doing now.
export const activePrograms = (programs) => programs.filter((p) => p.joined && !p.completedAt && p.id !== "pilates");

// "Add to my calendar": the .ics file (Apple Calendar, Outlook) and a Google Calendar link.
export function AddToCalendar({ event, compact = false }) {
  return (
    <div className={`flex gap-2 ${compact ? "" : "mt-3"}`}>
      <button
        type="button"
        onClick={() => downloadIcs(event)}
        className="min-h-10 flex-1 rounded-full border border-border-subtle bg-background px-3 text-xs font-bold text-foreground-secondary hover:bg-surface-raised"
      >
        Apple / Outlook (.ics)
      </button>
      <a
        href={googleCalendarUrl(event)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-10 flex-1 items-center justify-center rounded-full border border-border-subtle bg-background px-3 text-xs font-bold text-foreground-secondary hover:bg-surface-raised"
      >
        Google Calendar ↗
      </a>
    </div>
  );
}

// After a change: what happened, and what to do about the phone calendar.
//   mode "added" | "edited" | "removed"
function Done({ mode, event, notice, onClose }) {
  return (
    <div data-testid="event-done">
      <h3 className="text-base font-bold text-foreground">
        {mode === "added" ? "Event added" : mode === "edited" ? "Event updated" : "Event removed"}
      </h3>
      <p className="mt-1 text-sm text-muted">
        {mode === "removed"
          ? `${eventLabel(event)} is off your program and your Kairos calendar. Its workout adjustments are undone.`
          : event.programId
            ? "Your program's workouts around it are adjusted. Look for the badge on those days."
            : "It's on your Kairos calendar. Tie it to a program to have the workouts around it adjusted."}
      </p>
      {notice && <p className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground-secondary">{notice}</p>}

      {mode === "added" && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-2">Add to my calendar</p>
          <AddToCalendar event={event} />
        </div>
      )}
      {mode === "edited" && (
        <div className="mt-4 rounded-xl border border-border-subtle bg-background p-3" data-testid="phone-reminder">
          <p className="text-sm font-bold text-foreground">Update your phone calendar too</p>
          <p className="mt-1 text-xs text-muted">
            If you added this event to your phone&apos;s calendar, it still has the old details. Add it again (most calendars replace
            the old one) or change it there.
          </p>
          <AddToCalendar event={event} />
        </div>
      )}
      {mode === "removed" && (
        <div className="mt-4 rounded-xl border border-border-subtle bg-background p-3" data-testid="phone-reminder">
          <p className="text-sm font-bold text-foreground">Remove it from your phone calendar too</p>
          <p className="mt-1 text-xs text-muted">
            If you added {eventLabel(event)} to your phone&apos;s calendar, delete it there as well. Kairos can&apos;t change your
            phone&apos;s calendar for you.
          </p>
        </div>
      )}
      <button onClick={onClose} className="mt-5 min-h-11 w-full rounded-full bg-rival-red text-sm font-bold text-white">
        Done
      </button>
    </div>
  );
}

// Add or edit an event. `initial` pre-fills the form (Explore's "I'm competing"); with an `id` it
// edits that event. `onDone(event, mode)` after a change.
export default function EventSheet({ initial = {}, onClose, onDone }) {
  const { user } = useAuth();
  const { programs } = usePrograms();
  const { ready, events, allRules, storage } = useMemberEvents();
  const today = useToday();
  const choices = activePrograms(programs);
  const editing = initial.id ? events.find((e) => e.id === initial.id) : null;

  const [form, setForm] = useState(() => ({
    type: initial.type || "",
    date: initial.date || "",
    programId: initial.programId !== undefined ? initial.programId || "" : choices[0]?.id || "",
    name: initial.name || "",
    location: initial.location || "",
    linkUrl: initial.linkUrl || "",
  }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [done, setDone] = useState(null); // { mode, event, notice }

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const close = () => {
    if (done) onDone?.(done.event, done.mode);
    onClose();
  };

  const rules = form.type ? allRules[form.type] : null;
  const preview = form.type && today && form.date >= today ? { ...form, id: "preview" } : null;
  const partial = preview && form.programId ? partialTaperMessage(preview, allRules, today) : null;

  const save = async (e) => {
    e.preventDefault();
    if (!today) return;
    const input = { ...form, id: editing?.id, exploreEventId: initial.exploreEventId || null };
    const problem = validateEvent(input, { today, events, allRules, editingId: editing?.id });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await saveMemberEvent(input);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDone({
      mode: editing ? "edited" : "added",
      event: result.event,
      notice: result.event.programId ? partialTaperMessage(result.event, allRules, today) : null,
    });
  };

  const remove = async () => {
    setBusy(true);
    const result = await removeMemberEvent(editing.id);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDone({ mode: "removed", event: editing });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Event">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl sm:pb-5">
        {done ? (
          <Done {...done} onClose={close} />
        ) : !user ? (
          <div>
            <h3 className="text-base font-bold text-foreground">Sign in to add events</h3>
            <p className="mt-1 text-sm text-muted">Your events and tapers are saved with your account.</p>
            <div className="mt-4 flex gap-2">
              <button onClick={onClose} className="min-h-11 flex-1 rounded-full border border-border-subtle text-sm font-bold text-foreground-secondary">
                Not now
              </button>
              <Link href="/login" className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-rival-red text-sm font-bold text-white">
                Sign in
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={save} data-testid="event-form">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">{editing ? "Edit event" : "Add an event"}</h3>
              <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center text-muted hover:text-foreground">
                ✕
              </button>
            </div>
            <p className="text-xs text-muted-2">
              Your program tapers before it and gives you recovery days after, then picks up where you left off.
            </p>

            <label className={labelClass} htmlFor="ev-type">
              Event type
            </label>
            <select id="ev-type" value={form.type} onChange={set("type")} className={inputClass} data-testid="event-type">
              <option value="">Pick one</option>
              {TAPER_EVENT_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            {rules && <p className="mt-1 text-[11px] text-muted-2">Taper: {describeRules(rules)}</p>}

            <label className={labelClass} htmlFor="ev-date">
              Date
            </label>
            <input
              id="ev-date"
              type="date"
              value={form.date}
              min={today || undefined}
              max={today ? addDays(today, MAX_DAYS_AHEAD) : undefined}
              onChange={set("date")}
              className={inputClass}
              data-testid="event-date"
            />

            <label className={labelClass} htmlFor="ev-program">
              Program to taper
            </label>
            <select id="ev-program" value={form.programId} onChange={set("programId")} className={inputClass} data-testid="event-program">
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
              <option value="">None (calendar only)</option>
            </select>
            {choices.length === 0 && <p className="mt-1 text-[11px] text-muted-2">Start a program to have it taper for this event.</p>}
            {partial && <p className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-foreground-secondary">{partial}</p>}

            <label className={labelClass} htmlFor="ev-name">
              Name <span className="normal-case text-muted-3">(optional)</span>
            </label>
            <input
              id="ev-name"
              value={form.name}
              onChange={set("name")}
              maxLength={120}
              placeholder={form.type ? `e.g. Spring ${taperTypeLabel(form.type)}` : "e.g. Austin Half"}
              className={inputClass}
            />
            <label className={labelClass} htmlFor="ev-location">
              Location <span className="normal-case text-muted-3">(optional)</span>
            </label>
            <input id="ev-location" value={form.location} onChange={set("location")} maxLength={200} className={inputClass} />
            <label className={labelClass} htmlFor="ev-link">
              Official link <span className="normal-case text-muted-3">(optional)</span>
            </label>
            <input id="ev-link" value={form.linkUrl} onChange={set("linkUrl")} inputMode="url" placeholder="https://" className={inputClass} />

            {storage === "local" && (
              <p className="mt-3 text-[11px] text-muted-2">Saved on this device for now. It&apos;ll show on your other devices once events sync.</p>
            )}
            {error && (
              <p role="alert" className="mt-3 text-sm font-semibold text-rival-red">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !ready || !today}
              className="mt-5 min-h-11 w-full rounded-full bg-rival-red text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : editing ? "Save changes" : "Add event"}
            </button>
            {editing && (
              <button
                type="button"
                disabled={busy}
                onClick={() => (confirmRemove ? remove() : setConfirmRemove(true))}
                className="mt-2 min-h-11 w-full rounded-full border border-border-subtle text-sm font-bold text-foreground-secondary disabled:opacity-50"
              >
                {confirmRemove ? `Tap again to remove ${eventLabel(editing)}` : "Remove event"}
              </button>
            )}
            {editing && today && (
              <p className="mt-2 text-center text-[11px] text-muted-3">On {formatDate(editing.date, { today })}</p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
