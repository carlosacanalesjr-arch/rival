"use client";

import { useState } from "react";
import Link from "next/link";
import { eventFormatLabel } from "@/app/lib/business";
import ReportModal from "@/app/components/explore/ReportModal";
import ShareEventButton from "@/app/components/explore/ShareEvent";
import { eventTypeLabel } from "@/app/lib/eventTypes";
import EventTypeArt from "@/app/components/explore/EventTypeArt";
import { formatEventLocation, formatEventPrice, formatEventWhen } from "@/app/lib/eventDisplay";

function CalendarIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18" strokeLinecap="round" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

function ImagePlaceholderIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <path d="m21 15-5-5L5 21" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function KebabIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="5" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="12" cy="19" r="1.6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
      <path d="m5 12 5 5 9-10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TagIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" strokeLinejoin="round" />
      <circle cx="7.5" cy="7.5" r="1.5" />
    </svg>
  );
}

// Image, name, type badge, date and time, location, price (or "Free"), host, and the Register /
// Learn more link (new tab), plus "Sponsored" for paid promotion and the report menu every
// member-posted card has (Apple guideline 1.2). `distance` (miles) shows when filtering by place.
// Official events (approved by the admin) say "Official event", use the type's artwork instead
// of a photo (no organizer logos), and link to the official site; they have no report menu.
export default function EventCard({ event, onOpen, onReport, distance = null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const price = formatEventPrice(event);
  const location = formatEventLocation(event);
  const official = Boolean(event.official);

  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => onOpen(event.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(event.id);
        }
      }}
      className="relative cursor-pointer overflow-hidden rounded-2xl border border-border-subtle bg-surface"
    >
      <div className="relative flex h-36 w-full items-center justify-center overflow-hidden bg-surface-raised text-muted-3">
        {official ? (
          <EventTypeArt type={event.type} />
        ) : event.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- runtime uploads, not static assets
          <img src={event.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <ImagePlaceholderIcon />
        )}
        {official && (
          <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
            <CheckIcon /> Official event
          </span>
        )}
        {event.sponsored && (
          <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
            Sponsored
          </span>
        )}
      </div>

      <div className="p-3 pr-3">
        <div className="flex items-start gap-2 pr-20">
          <span className="shrink-0 rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">
            {eventFormatLabel(event.format) || eventTypeLabel(event.type)}
          </span>
        </div>
        <p className="mt-1.5 text-base font-bold leading-snug text-foreground">{event.title}</p>
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
          <CalendarIcon /> {formatEventWhen(event)}
        </p>
        {location && (
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
            <PinIcon /> <span className="truncate">{location}</span>
            {distance != null && <span className="shrink-0 text-muted-2">· {Math.round(distance)} mi</span>}
          </p>
        )}
        {price && (
          <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-foreground-secondary">
            <TagIcon /> {price}
          </p>
        )}
        <div className="mt-2.5 flex items-center gap-2">
          {event.hostBusinessId ? (
            <p className="min-w-0 flex-1 truncate text-[11px] text-muted-2">
              Hosted by{" "}
              <Link
                href={`/partners/${event.hostBusinessId}`}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className="font-semibold text-foreground-secondary underline-offset-2 hover:underline"
                data-testid="hosted-by"
              >
                {event.hostName}
              </Link>
            </p>
          ) : (
            <p className="min-w-0 flex-1 truncate text-[11px] text-muted-2">
              {official ? `Official site · ${event.hostName}` : `Hosted by ${event.hostName}`}
            </p>
          )}
          {event.linkUrl && (
            <a
              href={event.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-rival-red px-3.5 text-xs font-bold text-white hover:bg-red-600"
            >
              {event.linkLabel || "Register"} <span aria-hidden>↗</span>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </div>
      </div>

      <div className="absolute right-1 top-[9.25rem] flex" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <ShareEventButton event={event} compact />
        {!official && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="More options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="flex h-11 w-11 items-center justify-center text-muted-2 hover:text-foreground-secondary"
          >
            <KebabIcon />
          </button>
          {menuOpen && (
            <div role="menu" className="absolute right-1 top-11 z-10 w-36 overflow-hidden rounded-xl border border-border-subtle bg-surface-raised shadow-lg">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setShowReport(true);
                }}
                className="flex min-h-11 w-full items-center px-3 text-left text-sm font-semibold text-foreground-secondary hover:bg-black/40"
              >
                Report
              </button>
            </div>
          )}
        </div>
        )}
      </div>

      {showReport && (
        // stopPropagation here too — ReportModal is a JSX child of this card's clickable
        // root, and being position:fixed doesn't change that: without this, any click inside
        // the modal (a reason chip, the textarea, even Submit) bubbles up through the actual
        // DOM tree to the card's onClick and navigates to the event before the report lands.
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <ReportModal
            targetLabel={event.title}
            onClose={() => setShowReport(false)}
            onSubmit={(reason, note) => {
              onReport(event.id, reason, note);
              setShowReport(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
