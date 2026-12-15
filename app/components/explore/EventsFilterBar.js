"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { EVENT_TYPES } from "@/app/lib/eventTypes";
import { DATE_FILTERS, DISTANCE_OPTIONS } from "@/app/lib/eventDisplay";
import { searchPlaces } from "@/app/lib/stories";

// Explore > Races & Events filters: one row with an event-type dropdown and a "Filters" button.
// The button opens a panel for date, which events to show (official / local) and location; the
// filters in use show as small removable pills under the row.
//
// { type, date, source, locationText, point: { lat, lng, label } | null, distance: miles | null }
// source: "all", "official" (admin-approved official events) or "local" (posted by businesses).
export const DEFAULT_EVENT_FILTERS = { type: "all", date: "upcoming", source: "all", locationText: "", point: null, distance: null };

const SOURCE_OPTIONS = [
  { id: "all", label: "All events" },
  { id: "official", label: "Official events" },
  { id: "local", label: "Local" },
];

// ---- Remembered filters -------------------------------------------------------------------
// Saved on this device so Explore opens the way the member left it. "Near me" isn't saved (it's
// a live location); a city picked from the list is.
const STORAGE_KEY = "kairos_event_filters_v1";
let current = null; // this visit's filters, including Near me
let cachedRaw;
let cachedSaved = DEFAULT_EVENT_FILTERS;
const listeners = new Set();

function readSaved() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // unavailable: defaults
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      cachedSaved = parsed && typeof parsed === "object" ? { ...DEFAULT_EVENT_FILTERS, ...parsed } : DEFAULT_EVENT_FILTERS;
      // A type removed from app/lib/eventTypes.js since it was saved.
      if (cachedSaved.type !== "all" && !EVENT_TYPES.some((t) => t.id === cachedSaved.type)) cachedSaved = { ...cachedSaved, type: "all" };
    } catch {
      cachedSaved = DEFAULT_EVENT_FILTERS;
    }
  }
  return cachedSaved;
}

const getSnapshot = () => current || readSaved();
const getServerSnapshot = () => DEFAULT_EVENT_FILTERS;
function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function saveFilters(next) {
  current = next;
  const nearMe = next.point?.label === "Near me";
  const toSave = nearMe ? { ...next, point: null, locationText: "", distance: null } : next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch {
    // storage full or unavailable: remembered for this visit only
  }
  listeners.forEach((l) => l());
}

export function useSavedEventFilters() {
  const filters = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return [filters, saveFilters];
}

// ---- Pieces ---------------------------------------------------------------------------------

function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SlidersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" strokeLinecap="round" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  );
}

function Option({ selected, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`min-h-11 flex-1 rounded-xl border px-2 text-xs font-bold transition ${
        selected ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle bg-background text-muted hover:border-border-strong"
      }`}
    >
      {children}
    </button>
  );
}

function Pill({ label, onRemove }) {
  return (
    <span className="flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-surface-raised pl-3 text-[11px] font-semibold text-foreground-secondary">
      {label}
      <button type="button" onClick={onRemove} aria-label={`Remove filter: ${label}`} className="flex h-8 w-8 items-center justify-center text-muted-2 hover:text-foreground">
        ×
      </button>
    </span>
  );
}

const locationLabel = (f) => {
  if (f.point) return `${f.point.label === "Near me" ? "Near me" : f.point.label.split(",")[0]}${f.distance ? ` · ${f.distance} mi` : ""}`;
  return f.locationText.trim() ? `"${f.locationText.trim()}"` : null;
};

// The panel's location section: type a city and pick it (signed-in members get suggestions,
// which carry coordinates for the distance filter) or tap Near me, then choose a distance.
function LocationPicker({ draft, setDraft, canSearchPlaces }) {
  const [suggestions, setSuggestions] = useState([]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState(null);
  const query = draft.point ? "" : draft.locationText.trim();
  const latestQuery = useRef("");

  useEffect(() => {
    latestQuery.current = query;
    if (!canSearchPlaces || query.length < 2) return;
    const timer = setTimeout(() => {
      searchPlaces(query, "city")
        .then((places) => {
          if (latestQuery.current === query) setSuggestions(places.filter((p) => Number.isFinite(p.lat)).slice(0, 5));
        })
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [query, canSearchPlaces]);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const pickPlace = (p) => {
    setSuggestions([]);
    const label = [p.name, p.detail].filter(Boolean).join(", ");
    set({ point: { lat: p.lat, lng: p.lng, label }, locationText: label, distance: draft.distance || 50 });
  };

  const nearMe = () => {
    if (!navigator.geolocation) return setLocError("Location isn't available on this device.");
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setSuggestions([]);
        set({ point: { lat: pos.coords.latitude, lng: pos.coords.longitude, label: "Near me" }, locationText: "Near me", distance: draft.distance || 25 });
      },
      () => {
        setLocating(false);
        setLocError("Couldn't get your location. Type a city instead.");
      },
      { maximumAge: 10 * 60 * 1000, timeout: 10000 }
    );
  };

  return (
    <div>
      <div className="relative">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              value={draft.locationText}
              onChange={(e) => set({ locationText: e.target.value, point: null, distance: null })}
              placeholder="City or location"
              aria-label="City or location"
              className="min-h-11 w-full rounded-xl border border-border-subtle bg-background px-3 pr-9 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
            />
            {draft.locationText && (
              <button
                type="button"
                onClick={() => {
                  setSuggestions([]);
                  set({ point: null, locationText: "", distance: null });
                }}
                aria-label="Clear location"
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-muted-2 hover:text-foreground"
              >
                ×
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={nearMe}
            disabled={locating}
            className="min-h-11 shrink-0 rounded-xl border border-border-subtle bg-background px-3 text-xs font-bold text-foreground-secondary hover:border-border-strong disabled:opacity-50"
          >
            {locating ? "Locating…" : "Near me"}
          </button>
        </div>
        {query.length >= 2 && suggestions.length > 0 && (
          <ul className="absolute inset-x-0 top-12 z-20 overflow-hidden rounded-xl border border-border-subtle bg-surface-raised shadow-lg">
            {suggestions.map((p) => (
              <li key={p.placeId}>
                <button type="button" onClick={() => pickPlace(p)} className="flex min-h-11 w-full flex-col justify-center px-3 py-1.5 text-left hover:bg-black/20">
                  <span className="text-sm font-semibold text-foreground">{p.name}</span>
                  {p.detail && <span className="text-[11px] text-muted-2">{p.detail}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {locError && <p className="mt-1 text-xs text-rival-red">{locError}</p>}
      {draft.point && (
        <div className="mt-2 grid grid-cols-5 gap-1.5">
          {DISTANCE_OPTIONS.map((miles) => (
            <Option key={miles} selected={draft.distance === miles} onClick={() => set({ distance: miles })}>
              {miles} mi
            </Option>
          ))}
          <Option selected={!draft.distance} onClick={() => set({ distance: null })}>
            Any
          </Option>
        </div>
      )}
    </div>
  );
}

// Bottom sheet (centered on wide screens) with a draft of the filters; "Show N events" applies.
function FiltersSheet({ filters, onApply, onClose, canSearchPlaces, countEvents }) {
  const [draft, setDraft] = useState(filters);
  const count = countEvents ? countEvents(draft) : null;

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const section = (title, children) => (
    <div className="mt-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-2">{title}</p>
      <div className="mt-2">{children}</div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Event filters"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border-subtle bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl sm:pb-5"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-foreground">Filters</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center text-muted hover:text-foreground">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {section(
          "When",
          <div className="flex gap-2">
            {DATE_FILTERS.map((d) => (
              <Option key={d.id} selected={draft.date === d.id} onClick={() => setDraft((x) => ({ ...x, date: d.id }))}>
                {d.label}
              </Option>
            ))}
          </div>
        )}

        {section(
          "Show",
          <div className="flex gap-2">
            {SOURCE_OPTIONS.map((o) => (
              <Option key={o.id} selected={draft.source === o.id} onClick={() => setDraft((x) => ({ ...x, source: o.id }))}>
                {o.label}
              </Option>
            ))}
          </div>
        )}

        {section("Location", <LocationPicker draft={draft} setDraft={setDraft} canSearchPlaces={canSearchPlaces} />)}

        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={() => setDraft({ ...DEFAULT_EVENT_FILTERS, type: draft.type })}
            className="min-h-11 rounded-full border border-border-subtle px-5 text-sm font-bold text-foreground-secondary hover:border-border-strong"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => onApply(draft)}
            className="min-h-11 flex-1 rounded-full bg-rival-red text-sm font-bold text-white hover:bg-red-600"
          >
            {count == null ? "Show events" : count === 0 ? "No matching events" : `Show ${count} event${count === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// Controlled by the parent screen (filters + onChange). countEvents(filters) -> number, for the
// panel's "Show N events" button.
export default function EventsFilterBar({ filters, onChange, canSearchPlaces, countEvents }) {
  const [open, setOpen] = useState(false);
  const set = (patch) => onChange({ ...filters, ...patch });

  const pills = [];
  if (filters.date !== "upcoming") pills.push({ key: "date", label: DATE_FILTERS.find((d) => d.id === filters.date)?.label, clear: { date: "upcoming" } });
  if (filters.source !== "all") pills.push({ key: "source", label: SOURCE_OPTIONS.find((o) => o.id === filters.source)?.label, clear: { source: "all" } });
  const loc = locationLabel(filters);
  if (loc) pills.push({ key: "loc", label: loc, clear: { point: null, locationText: "", distance: null } });

  return (
    <div className="px-4 pb-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <select
            value={filters.type}
            onChange={(e) => set({ type: e.target.value })}
            aria-label="Event type"
            className="min-h-11 w-full appearance-none rounded-xl border border-border-subtle bg-surface pl-3 pr-9 text-sm font-semibold text-foreground focus:border-rival-red focus:outline-none"
          >
            <option value="all">All event types</option>
            {EVENT_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-2">
            <ChevronIcon />
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-sm font-semibold transition ${
            pills.length ? "border-rival-red/60 bg-rival-red/10 text-rival-red" : "border-border-subtle bg-surface text-foreground-secondary hover:border-border-strong"
          }`}
        >
          <SlidersIcon /> Filters
          {pills.length > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rival-red px-1 text-[10px] font-bold text-white">{pills.length}</span>
          )}
        </button>
      </div>

      {pills.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {pills.map((p) => (
            <Pill key={p.key} label={p.label} onRemove={() => set(p.clear)} />
          ))}
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_EVENT_FILTERS, type: filters.type })}
            className="min-h-8 px-2 text-[11px] font-semibold text-muted-2 underline hover:text-foreground"
          >
            Clear all
          </button>
        </div>
      )}

      {open && (
        <FiltersSheet
          filters={filters}
          canSearchPlaces={canSearchPlaces}
          countEvents={countEvents}
          onClose={() => setOpen(false)}
          onApply={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

