"use client";

import { useState } from "react";
import { usePrograms } from "@/app/lib/ProgramsContext";
import { formatEventLocation } from "@/app/lib/eventDisplay";
import { useMemberEvents, useToday } from "@/app/lib/taper/eventsStore";
import { formatDate } from "@/app/lib/taper/taperPlan";
import EventSheet, { AddToCalendar, activePrograms } from "@/app/components/taper/EventSheet";

// The taper type an Explore event most likely is, from its title and description.
export function guessTaperType(event) {
  const text = `${event.title || ""} ${event.description || ""}`.toLowerCase();
  if (/hyrox/.test(text)) return "hyrox";
  if (/\bdeka\b/.test(text)) return "deka";
  if (/half[\s-]*marathon|13\.1/.test(text)) return "half_marathon";
  if (/marathon|26\.2/.test(text)) return "marathon";
  if (/\b10\s?k\b/.test(text)) return "10k";
  if (/\b5\s?k\b/.test(text)) return "5k";
  if (/weightlifting|olympic lifting|\bmeet\b|usaw|snatch|clean (and|&) jerk/.test(text)) return "weightlifting";
  return "other";
}

// The event's date where it happens, as "YYYY-MM-DD".
function eventDate(event) {
  if (!event.startsAt) return "";
  try {
    return new Date(event.startsAt).toLocaleDateString("en-CA", { timeZone: event.timeZone || undefined });
  } catch {
    return new Date(event.startsAt).toLocaleDateString("en-CA");
  }
}

// Best program to taper for this type: one of theirs in the matching category, else the first.
function guessProgram(type, programs) {
  const mine = activePrograms(programs);
  const want = {
    hyrox: ["HYROX"],
    deka: ["DEKA"],
    "5k": ["Running"],
    "10k": ["Running"],
    half_marathon: ["Running"],
    marathon: ["Running"],
    weightlifting: ["Olympic Weightlifting", "Strength & Conditioning"],
  }[type];
  return (want && mine.find((p) => want.includes(p.category))) || mine[0] || null;
}

// Explore event page: "I'm competing" adds it to the member's events (and their program's taper),
// filled in from the event. Once added: shows that, with Edit and Add to my calendar.
export default function CompetingButton({ event }) {
  const { programs } = usePrograms();
  const { events } = useMemberEvents();
  const today = useToday();
  const [sheet, setSheet] = useState(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const mine = events.find((e) => e.exploreEventId === event.id);

  const openNew = () => {
    const type = guessTaperType(event);
    setSheet({
      type,
      date: eventDate(event),
      programId: guessProgram(type, programs)?.id || "",
      name: event.title || "",
      location: formatEventLocation(event),
      linkUrl: event.linkUrl || "",
      exploreEventId: event.id,
    });
  };

  return (
    <>
      {mine ? (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3" data-testid="competing">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-bold text-foreground">
              ✓ You&apos;re competing{today ? ` · ${formatDate(mine.date, { today })}` : ""}
            </p>
            <button type="button" onClick={() => setSheet(mine)} className="text-xs font-bold text-rival-red">
              Edit
            </button>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {mine.programId ? "Your program tapers for it." : "On your calendar. Edit to tie it to a program."}
          </p>
          {showCalendar ? (
            <AddToCalendar event={mine} />
          ) : (
            <button type="button" onClick={() => setShowCalendar(true)} className="mt-2 text-xs font-semibold text-muted hover:text-foreground">
              Add to my calendar
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={openNew}
          className="min-h-11 w-full rounded-full border border-rival-red bg-rival-red/10 text-sm font-extrabold text-rival-red hover:bg-rival-red/20"
          data-testid="im-competing"
        >
          I&apos;m competing
        </button>
      )}
      {sheet && <EventSheet initial={sheet} onClose={() => setSheet(null)} />}
    </>
  );
}
