// "Add to my calendar" for a member's event: an .ics file (Apple Calendar, Outlook and most
// others open it) and a Google Calendar link. All-day events on the event's date, with its name,
// location and official link.

import { addDays, eventLabel } from "@/app/lib/taper/taperPlan";
import { taperTypeLabel } from "@/app/lib/taper/taperConfig";

const compact = (iso) => iso.replace(/-/g, "");

// Text as an .ics value: backslash, semicolon, comma and line breaks escaped.
const escapeText = (s) =>
  String(s || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

// .ics lines are at most 75 bytes; longer ones continue on the next line after a space.
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

function description(event) {
  const lines = [`${taperTypeLabel(event.type)} on your Kairos calendar.`];
  if (event.linkUrl) lines.push(`Official site: ${event.linkUrl}`);
  return lines.join("\n");
}

const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// The .ics file's text. Re-downloading after an edit keeps the same UID with a higher SEQUENCE,
// so calendars that support updates change the event in place instead of adding a second one.
export function buildIcs(event, now = new Date()) {
  const updated = event.updatedAt ? new Date(event.updatedAt) : now;
  const sequence = Math.max(0, Math.floor((updated.getTime() - Date.UTC(2026, 0, 1)) / 1000));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kairos//Member events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.id}@kairos-events`,
    `DTSTAMP:${stamp(now)}`,
    `SEQUENCE:${sequence}`,
    `DTSTART;VALUE=DATE:${compact(event.date)}`,
    `DTEND;VALUE=DATE:${compact(addDays(event.date, 1))}`,
    `SUMMARY:${escapeText(eventLabel(event))}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(event.linkUrl ? [`URL:${event.linkUrl.replace(/[\r\n]/g, "")}`] : []),
    `DESCRIPTION:${escapeText(description(event))}`,
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function icsFileName(event) {
  const base = eventLabel(event)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${base || "event"}-${event.date}.ics`;
}

// Starts the .ics download in the browser.
export function downloadIcs(event) {
  const blob = new Blob([buildIcs(event)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = icsFileName(event);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// "Add to Google Calendar" link (opens Google Calendar with the event filled in).
export function googleCalendarUrl(event) {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: eventLabel(event),
    dates: `${compact(event.date)}/${compact(addDays(event.date, 1))}`,
    details: description(event),
  });
  if (event.location) params.set("location", event.location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
