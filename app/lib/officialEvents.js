"use client";

import { supabase } from "@/app/lib/supabase";
import { EVENT_TYPES } from "@/app/lib/eventTypes";

// Official events (HYROX, DEKA, Spartan, major marathons): listed in data/official-events.json,
// imported into a pending queue (Admin > Events), and shown to members only once approved.
// Stored in their own table (supabase/migrations/20261224000000_official_events.sql), apart from
// the events businesses post. Every call reports { status: "unavailable" } while the table doesn't
// exist yet.

const TABLE = "official_events";
const COLUMNS =
  "id, name, event_type, city, country, starts_on, ends_on, registration_url, source_url, latitude, longitude, " +
  "status, reviewed_at, created_at";
export const OFFICIAL_ID_PREFIX = "official-";
export const OFFICIAL_STATUSES = ["pending", "approved", "rejected"];

const isMissing = (error) => ["PGRST205", "42P01"].includes(error?.code);

// Same normalization as public.official_event_key() in the migration: an event with the same
// name, start date and city is a duplicate, whatever the spacing, case or punctuation.
const normalize = (text) =>
  String(text || "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
export const officialEventKey = (name, startDate, city) => `${normalize(name)}|${startDate || ""}|${normalize(city)}`;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function validDate(text) {
  const m = DATE_RE.exec(String(text || ""));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const isHttps = (url) => {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

// data/official-events.json -> rows ready to import, plus what was skipped and why.
// { rows: [{ ...columns, dedupe_key }], invalid: [{ name, reason }], duplicates: number }
export function readOfficialEventsFile(file) {
  const list = Array.isArray(file?.events) ? file.events : [];
  const rows = [];
  const invalid = [];
  const seen = new Set();
  let duplicates = 0;
  for (const e of list) {
    const name = String(e?.name || "").trim();
    const city = String(e?.city || "").trim();
    const endDate = e?.endDate || e?.startDate;
    const problem = !name
      ? "missing name"
      : !city
        ? "missing city"
        : !validDate(e.startDate)
          ? "startDate must be YYYY-MM-DD"
          : !validDate(endDate) || endDate < e.startDate
            ? "endDate must be YYYY-MM-DD, on or after startDate"
            : !isHttps(e.registrationUrl)
              ? "registrationUrl must start with https://"
              : !isHttps(e.sourceUrl)
                ? "sourceUrl must start with https://"
                : !EVENT_TYPES.some((t) => t.id === (e.type || "races"))
                  ? `unknown type "${e.type}"`
                  : null;
    if (problem) {
      invalid.push({ name: name || "(no name)", reason: problem });
      continue;
    }
    const key = officialEventKey(name, e.startDate, city);
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    const lat = Number(e.lat);
    const lng = Number(e.lng);
    const hasPoint = e.lat != null && e.lng != null && Number.isFinite(lat) && Number.isFinite(lng);
    rows.push({
      name,
      event_type: e.type || "races",
      city,
      country: String(e.country || "").trim(),
      starts_on: e.startDate,
      ends_on: endDate,
      registration_url: e.registrationUrl,
      source_url: e.sourceUrl,
      latitude: hasPoint ? lat : null,
      longitude: hasPoint ? lng : null,
      dedupe_key: key,
    });
  }
  return { rows, invalid, duplicates };
}

// A database row -> the admin queue's shape.
export function officialRow(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.event_type,
    city: row.city,
    country: row.country || "",
    startDate: row.starts_on,
    endDate: row.ends_on,
    registrationUrl: row.registration_url,
    sourceUrl: row.source_url,
    lat: row.latitude,
    lng: row.longitude,
    status: row.status,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
  };
}

const localDay = (ymd, hours = 0, minutes = 0) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, hours, minutes);
};

// "hyrox.com" from a link, for "Official site · hyrox.com".
export function siteName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// An approved row (or the admin shape) -> the shape Explore's cards and detail page use. Dates
// have no times, so the event runs all day, start to end, wherever the member is.
export function officialToEvent(row) {
  const e = row.startDate ? row : officialRow(row);
  return {
    id: `${OFFICIAL_ID_PREFIX}${e.id}`,
    source: "official",
    official: true,
    ownerId: null,
    type: e.type,
    title: e.name,
    description: "",
    startsAt: localDay(e.startDate).toISOString(),
    endsAt: localDay(e.endDate, 23, 59).toISOString(),
    allDay: true,
    timeZone: null,
    venue: "",
    city: [e.city, e.country].filter(Boolean).join(", "),
    lat: e.lat ?? null,
    lng: e.lng ?? null,
    priceCents: 0,
    priceUnknown: true,
    hostName: siteName(e.registrationUrl) || "Official site",
    linkUrl: e.registrationUrl,
    linkLabel: "Official site",
    sourceUrl: e.sourceUrl,
    imageUrl: null,
    sponsored: false,
    status: e.status === "approved" ? "active" : e.status,
    officialStatus: e.status,
    createdAt: e.createdAt,
  };
}

const todayYmd = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1); // a day of slack; the app hides it at the member's own midnight
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// Members: approved events that haven't ended, soonest first.
export async function fetchApprovedOfficialEvents() {
  const { data, error } = await supabase
    .from(TABLE)
    .select(COLUMNS)
    .eq("status", "approved")
    .gte("ends_on", todayYmd())
    .order("starts_on", { ascending: true })
    .limit(500);
  if (isMissing(error)) return { status: "unavailable" };
  if (error) {
    console.error("Couldn't load official events", error);
    return { status: "error" };
  }
  return { status: "ok", events: (data || []).map(officialToEvent) };
}

// One event by its Explore id ("official-<uuid>"), whatever its status (the admin sees all).
export async function fetchOfficialEvent(exploreId) {
  const id = String(exploreId).slice(OFFICIAL_ID_PREFIX.length);
  if (!/^[0-9a-f-]{36}$/.test(id)) return { status: "ok", event: null };
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq("id", id).maybeSingle();
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error" };
  return { status: "ok", event: data ? officialToEvent(data) : null };
}

// Admin: everything, soonest first.
export async function fetchAllOfficialEvents() {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).order("starts_on", { ascending: true }).limit(2000);
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error", error: error.message };
  return { status: "ok", events: (data || []).map(officialRow) };
}

// Admin: adds the file's events to the pending queue. Ones already in the table (same name, start
// date and city, whatever their status) are left alone. Returns { status, added }.
export async function importOfficialEvents(rows) {
  if (rows.length === 0) return { status: "ok", added: 0 };
  const { data, error } = await supabase
    .from(TABLE)
    .upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true })
    .select("id");
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error", error: error.message };
  return { status: "ok", added: (data || []).length };
}

// Admin: approve, reject, or move back to pending.
export async function setOfficialStatus(id, status) {
  const { data, error } = await supabase.from(TABLE).update({ status }).eq("id", id).select(COLUMNS).maybeSingle();
  if (error) return { status: "error", error: error.message };
  if (!data) return { status: "error", error: "Not found, or you don't have access." };
  return { status: "ok", event: officialRow(data) };
}
