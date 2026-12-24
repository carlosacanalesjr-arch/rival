// Server-only. Event sharing (app/lib/eventShare.js):
//   - publicEvent(id): the few fields the public preview page (/e/<id>) and its images show, read
//     with the service role for that one event only, and only if members can see it on Explore.
//     The anon role gets no access to any table (20270108000000_members_only.sql stays as it is).
//   - recordShare / shareCounts: share counts by event and method, in event_shares
//     (supabase/migrations/20270112000000_event_sharing.sql). Until that runs, recording is skipped
//     and the admin's analytics say to run it.
import { serviceSupabase } from "@/app/lib/server/serviceSupabase";
import { formatEventLocation, formatEventWhen } from "@/app/lib/eventDisplay";
import { SHARE_METHODS, isShareableId, shortDescription } from "@/app/lib/eventShare";

const MISSING = new Set(["42P01", "PGRST205", "PGRST204", "42703"]);
const isMissing = (error) => Boolean(error) && (MISSING.has(error.code) || /does not exist|schema cache/i.test(error.message || ""));

// (officialEvents.js is a client module, so these two are repeated here.)
const siteName = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const utcDay = (ymd, h = 0, m = 0) => {
  const [y, mo, d] = String(ymd).split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, m)).toISOString();
};

const httpsOnly = (url) => {
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
};

// { id, title, when, location, imageUrl, description, linkUrl, linkLabel, type, official } or null.
export async function publicEvent(id) {
  if (!isShareableId(id)) return null;
  const db = serviceSupabase();
  if (!db) return null;
  try {
    if (id.startsWith("official-")) {
      const { data, error } = await db
        .from("official_events")
        .select("id, name, event_type, city, country, starts_on, ends_on, registration_url, status")
        .eq("id", id.slice("official-".length))
        .eq("status", "approved")
        .maybeSingle();
      if (error || !data) return null;
      // All-day, in UTC so the date reads the same wherever the page is rendered.
      const e = { startsAt: utcDay(data.starts_on), endsAt: utcDay(data.ends_on, 23, 59), allDay: true, timeZone: "UTC", city: [data.city, data.country].filter(Boolean).join(", ") };
      return {
        id,
        title: data.name,
        when: formatEventWhen(e),
        location: formatEventLocation(e),
        imageUrl: null,
        description: "",
        linkUrl: httpsOnly(data.registration_url),
        linkLabel: `Official site · ${siteName(data.registration_url) || "link"}`,
        type: data.event_type,
        official: true,
      };
    }
    const { data, error } = await db
      .from("explore_events")
      .select("id, event_type, title, description, starts_at, ends_at, time_zone, venue, city, link_url, link_label, image_url, status")
      .eq("id", id)
      .eq("status", "active")
      .maybeSingle();
    if (error || !data) return null;
    const e = { startsAt: data.starts_at, endsAt: data.ends_at, timeZone: data.time_zone, venue: data.venue, city: data.city };
    return {
      id,
      title: data.title,
      when: formatEventWhen(e),
      location: formatEventLocation(e),
      imageUrl: httpsOnly(data.image_url),
      description: shortDescription(data.description),
      linkUrl: httpsOnly(data.link_url),
      linkLabel: data.link_label || "Official link",
      type: data.event_type,
      official: false,
    };
  } catch (err) {
    console.error("Couldn't read the shared event", err);
    return null;
  }
}

// Best effort: { recorded: boolean, ready: boolean }.
export async function recordShare(eventId, method, userId) {
  if (!isShareableId(eventId) || !SHARE_METHODS.includes(method)) return { recorded: false, ready: true };
  const db = serviceSupabase();
  if (!db) return { recorded: false, ready: false };
  const { error } = await db.from("event_shares").insert({ event_id: eventId, method, user_id: userId || null });
  if (error) {
    if (!isMissing(error)) console.error("Couldn't record the share", error);
    return { recorded: false, ready: !isMissing(error) };
  }
  return { recorded: true, ready: true };
}

// Admin analytics: { ready, total, byMethod: {method: n}, events: [{ id, title, total, byMethod }] }
// for shares between `from` and `to` (YYYY-MM-DD, inclusive).
export async function shareCounts({ from, to }) {
  const empty = { ready: false, total: 0, byMethod: {}, events: [] };
  const db = serviceSupabase();
  if (!db) return empty;
  const rows = [];
  for (let page = 0; page < 50; page++) {
    const { data, error } = await db
      .from("event_shares")
      .select("event_id, method")
      .gte("created_at", `${from}T00:00:00Z`)
      .lt("created_at", new Date(Date.parse(`${to}T00:00:00Z`) + 86400000).toISOString())
      .order("id", { ascending: true })
      .range(page * 1000, page * 1000 + 999);
    if (error) {
      if (isMissing(error)) return empty;
      throw error;
    }
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const byMethod = Object.fromEntries(SHARE_METHODS.map((m) => [m, 0]));
  const perEvent = new Map();
  for (const r of rows) {
    byMethod[r.method] = (byMethod[r.method] || 0) + 1;
    const e = perEvent.get(r.event_id) || { id: r.event_id, total: 0, byMethod: {} };
    e.total += 1;
    e.byMethod[r.method] = (e.byMethod[r.method] || 0) + 1;
    perEvent.set(r.event_id, e);
  }
  const events = [...perEvent.values()].sort((a, b) => b.total - a.total).slice(0, 100);
  // Names (whatever the event's status now).
  const official = events.filter((e) => e.id.startsWith("official-")).map((e) => e.id.slice(9));
  const posted = events.filter((e) => !e.id.startsWith("official-")).map((e) => e.id);
  const names = {};
  if (posted.length) {
    const { data } = await db.from("explore_events").select("id, title").in("id", posted);
    for (const r of data || []) names[r.id] = r.title;
  }
  if (official.length) {
    const { data } = await db.from("official_events").select("id, name").in("id", official);
    for (const r of data || []) names[`official-${r.id}`] = r.name;
  }
  return { ready: true, total: rows.length, byMethod, events: events.map((e) => ({ ...e, title: names[e.id] || "Deleted event" })) };
}
