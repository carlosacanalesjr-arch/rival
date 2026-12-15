"use client";

import { useEffect, useRef, useState } from "react";
import { EVENT_TYPES } from "@/app/lib/eventTypes";
import { DATE_FILTERS, DISTANCE_OPTIONS } from "@/app/lib/eventDisplay";
import { searchPlaces } from "@/app/lib/stories";
import ScrollFadeRow from "@/app/components/explore/ScrollFadeRow";

const TYPE_OPTIONS = [{ id: "all", label: "All" }, ...EVENT_TYPES];

// { type, date, source, locationText, point: { lat, lng, label } | null, distance: miles | null }
// source: "all", "official" (admin-approved official events) or "local" (posted by businesses).
export const DEFAULT_EVENT_FILTERS = { type: "all", date: "upcoming", source: "all", locationText: "", point: null, distance: null };

const SOURCE_OPTIONS = [
  { id: "official", label: "Official events" },
  { id: "local", label: "Local" },
];

function Chip({ selected, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`min-h-11 shrink-0 rounded-full border px-4 text-xs font-bold transition ${
        selected ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle bg-surface text-muted hover:border-border-strong"
      }`}
    >
      {children}
    </button>
  );
}

// Controlled by the parent screen (filters + onChange). Location: type a city and pick it from
// the suggestions (signed-in members) or tap "Near me", then choose a distance. Typing without
// picking just matches the event's city or venue text.
export default function EventsFilterBar({ filters, onChange, canSearchPlaces }) {
  const set = (patch) => onChange({ ...filters, ...patch });
  const [suggestions, setSuggestions] = useState([]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState(null);
  const query = filters.point ? "" : filters.locationText.trim();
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

  const pickPlace = (p) => {
    setSuggestions([]);
    const label = [p.name, p.detail].filter(Boolean).join(", ");
    set({ point: { lat: p.lat, lng: p.lng, label }, locationText: label, distance: filters.distance || 50 });
  };

  const nearMe = () => {
    if (!navigator.geolocation) return setLocError("Location isn't available on this device.");
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setSuggestions([]);
        set({ point: { lat: pos.coords.latitude, lng: pos.coords.longitude, label: "Near me" }, locationText: "Near me", distance: filters.distance || 25 });
      },
      () => {
        setLocating(false);
        setLocError("Couldn't get your location. Type a city instead.");
      },
      { maximumAge: 10 * 60 * 1000, timeout: 10000 }
    );
  };

  const clearLocation = () => {
    setSuggestions([]);
    set({ point: null, locationText: "", distance: null });
  };

  return (
    <div className="space-y-2.5 px-4 pb-3">
      <ScrollFadeRow>
        {TYPE_OPTIONS.map((t) => (
          <Chip key={t.id} selected={filters.type === t.id} onClick={() => set({ type: t.id })}>
            {t.label}
          </Chip>
        ))}
      </ScrollFadeRow>

      <ScrollFadeRow>
        {DATE_FILTERS.map((d) => (
          <Chip key={d.id} selected={filters.date === d.id} onClick={() => set({ date: d.id })}>
            {d.label}
          </Chip>
        ))}
        <span aria-hidden className="mx-0.5 w-px shrink-0 self-stretch bg-border-subtle" />
        {SOURCE_OPTIONS.map((o) => (
          <Chip
            key={o.id}
            selected={filters.source === o.id}
            onClick={() => set({ source: filters.source === o.id ? "all" : o.id })}
          >
            {o.label}
          </Chip>
        ))}
      </ScrollFadeRow>

      <div className="relative">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              value={filters.locationText}
              onChange={(e) => set({ locationText: e.target.value, point: null, distance: null })}
              placeholder="City or location"
              aria-label="City or location"
              className="min-h-11 w-full rounded-xl border border-border-subtle bg-surface px-3 pr-9 text-sm text-foreground placeholder:text-muted-3 focus:border-rival-red focus:outline-none"
            />
            {filters.locationText && (
              <button
                type="button"
                onClick={clearLocation}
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
            className="min-h-11 shrink-0 rounded-xl border border-border-subtle bg-surface px-3 text-xs font-bold text-foreground-secondary hover:border-border-strong disabled:opacity-50"
          >
            {locating ? "Locating…" : "Near me"}
          </button>
        </div>
        {query.length >= 2 && suggestions.length > 0 && (
          <ul className="absolute inset-x-0 top-12 z-20 overflow-hidden rounded-xl border border-border-subtle bg-surface-raised shadow-lg">
            {suggestions.map((p) => (
              <li key={p.placeId}>
                <button
                  type="button"
                  onClick={() => pickPlace(p)}
                  className="flex min-h-11 w-full flex-col justify-center px-3 py-1.5 text-left hover:bg-black/20"
                >
                  <span className="text-sm font-semibold text-foreground">{p.name}</span>
                  {p.detail && <span className="text-[11px] text-muted-2">{p.detail}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {locError && <p className="mt-1 text-xs text-rival-red">{locError}</p>}
      </div>

      {filters.point && (
        <ScrollFadeRow>
          {DISTANCE_OPTIONS.map((miles) => (
            <Chip key={miles} selected={filters.distance === miles} onClick={() => set({ distance: miles })}>
              Within {miles} mi
            </Chip>
          ))}
          <Chip selected={!filters.distance} onClick={() => set({ distance: null })}>
            Any distance
          </Chip>
        </ScrollFadeRow>
      )}
    </div>
  );
}
