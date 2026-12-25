// Formatting and filtering for Explore events (app/lib/exploreEvents.js shape). No "use client".

// "Sat, Jan 10 · 7:00 AM – 11:00 AM", "Jan 10 – Jan 12", or "Sat, Jan 10" for all-day events.
// Times show in the event's own time zone (the poster's), with its abbreviation when it differs
// from the viewer's.
export function formatEventWhen(event) {
  if (!event.startsAt) return "";
  const start = new Date(event.startsAt);
  const end = event.endsAt ? new Date(event.endsAt) : null;
  const timeZone = safeZone(event.timeZone);
  const day = (d) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone });
  const shortDay = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
  const time = (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  // No times given: midnight to 11:59 PM (or an old post with just a date).
  const allDay = event.allDay || (time(start) === "12:00 AM" && (!end || time(end) === "11:59 PM"));
  const sameDay = end && day(start) === day(end);
  if (allDay) return sameDay || !end ? day(start) : `${shortDay(start)} – ${shortDay(end)}`;
  if (end && !sameDay && end - start >= 20 * 60 * 60 * 1000) return `${shortDay(start)} – ${shortDay(end)}`;
  const zone = timeZone && timeZone !== viewerZone() ? ` ${zoneAbbrev(start, timeZone)}` : "";
  return `${day(start)} · ${time(start)}${sameDay ? ` – ${time(end)}` : ""}${zone}`;
}

function safeZone(zone) {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

function viewerZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function zoneAbbrev(date, timeZone) {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
    .formatToParts(date)
    .find((p) => p.type === "timeZoneName");
  return part?.value || "";
}

// "Free", "$25", "$12.50"; null when an old event never had a price.
export function formatEventPrice(event) {
  if (event.priceUnknown) return null;
  // Kairos partners describe their price in words ("$45 early bird, $60 after Mar 1").
  if (event.priceInfo) return event.priceInfo;
  if (event.hostBusinessId) return null;
  if (!event.priceCents) return "Free";
  const dollars = event.priceCents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}

// "Austin Convention Center · Austin, Texas"
export function formatEventLocation(event) {
  return [event.venue, event.city].filter(Boolean).join(" · ");
}

// Hasn't ended yet.
export const isEventLive = (event, now = Date.now()) => !event.endsAt || Date.parse(event.endsAt) > now;

// Date filter: "upcoming" (everything that hasn't ended), "week" (through this Sunday), "month"
// (through the end of this month). Events already under way count.
export const DATE_FILTERS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
];

export function matchesDateFilter(event, filter, now = new Date()) {
  if (filter === "upcoming" || !event.startsAt) return true;
  const limit =
    filter === "week"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7) + 1)
      : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return new Date(event.startsAt) < limit;
}

// Miles between two { lat, lng } points (great-circle).
export function milesBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

export const DISTANCE_OPTIONS = [10, 25, 50, 100];

// Text match on the event's city or venue, for a typed location that wasn't picked from the list.
function matchesLocationText(event, text) {
  const q = String(text || "").trim().toLowerCase();
  if (!q) return true;
  return `${event.city} ${event.venue}`.toLowerCase().includes(q);
}

// Explore's event filters (see EventsFilterBar) applied to a list of live events. Returns
// [{ event, miles }], miles set when a place is picked. With a place and a distance, only events
// with a known location within that distance stay. Sponsored (paid) business events come first;
// the rest keep their order (soonest first).
export function applyEventFilters(events, filters, now = new Date()) {
  const { type, date, source = "all", locationText, point, distance } = filters;
  const list = events
    .filter((e) => source === "all" || (source === "official") === Boolean(e.official))
    .filter((e) => type === "all" || e.type === type)
    .filter((e) => matchesDateFilter(e, date, now))
    .map((e) => ({
      event: e,
      miles: point && Number.isFinite(e.lat) && Number.isFinite(e.lng) ? milesBetween(point, e) : null,
    }))
    .filter(({ event, miles }) => (point ? !distance || (miles != null && miles <= distance) : matchesLocationText(event, locationText)));
  return [...list.filter(({ event }) => event.sponsored), ...list.filter(({ event }) => !event.sponsored)];
}
