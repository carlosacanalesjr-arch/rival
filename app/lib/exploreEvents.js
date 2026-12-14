"use client";

import { supabase } from "@/app/lib/supabase";
import { LEGACY_EVENT_TYPES } from "@/app/lib/eventTypes";

// Reads and writes Explore events in Supabase
// (supabase/migrations/20261223000000_explore_events.sql). Row-level security decides who can do
// what: business accounts and the admin post; posters and the admin change; anyone reads live ones.
// Every call reports { status: "unavailable" } while the table doesn't exist yet, so EventsContext
// can fall back to the old on-device store.

const TABLE = "explore_events";
const BUCKET = "event-media";
const COLUMNS =
  "id, owner_id, event_type, title, description, starts_at, ends_at, time_zone, venue, city, latitude, longitude, " +
  "price_cents, host_name, link_url, link_label, image_url, sponsored, status, created_at";

const isMissing = (error) => ["PGRST205", "42P01"].includes(error?.code);

// A database row -> the shape the app uses.
export function rowToEvent(row) {
  return {
    id: row.id,
    source: "db",
    ownerId: row.owner_id,
    type: row.event_type,
    title: row.title,
    description: row.description || "",
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timeZone: row.time_zone || null,
    venue: row.venue || "",
    city: row.city || "",
    lat: row.latitude,
    lng: row.longitude,
    priceCents: row.price_cents || 0,
    hostName: row.host_name,
    linkUrl: row.link_url,
    linkLabel: row.link_label || "Register",
    imageUrl: row.image_url,
    sponsored: Boolean(row.sponsored),
    status: row.status,
    createdAt: row.created_at,
  };
}

// An event saved on a device before the table existed -> the same shape. Old posts had a typed
// date ("Oct 18, 2026") and a sport type; they last all day.
export function legacyToEvent(e) {
  if (e.startsAt) return { ...e, source: "local" };
  const day = new Date(e.date);
  const valid = !Number.isNaN(day.getTime());
  const end = valid ? new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1) : null;
  return {
    id: e.id,
    source: "local",
    ownerId: null,
    postedByEmail: e.postedByEmail,
    type: LEGACY_EVENT_TYPES[e.type] || e.type || "races",
    title: e.title,
    description: e.description || "",
    startsAt: valid ? day.toISOString() : null,
    endsAt: end ? end.toISOString() : null,
    allDay: true,
    timeZone: null,
    venue: e.location || "",
    city: "",
    lat: null,
    lng: null,
    priceCents: 0,
    priceUnknown: true,
    hostName: e.hostName || "",
    linkUrl: e.registrationLink,
    linkLabel: "Register",
    imageUrl: e.imageUrl || null,
    sponsored: false,
    status: e.status === "reported" ? "reported" : "active",
    createdAt: e.createdAt,
  };
}

// Live events (not ended, not removed), soonest first.
export async function fetchLiveEvents() {
  const { data, error } = await supabase
    .from(TABLE)
    .select(COLUMNS)
    .eq("status", "active")
    .gt("ends_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(500);
  if (isMissing(error)) return { status: "unavailable" };
  if (error) {
    console.error("Couldn't load events", error);
    return { status: "error" };
  }
  return { status: "ok", events: (data || []).map(rowToEvent) };
}

// Everything this account posted, including past and removed ones (the business dashboard).
export async function fetchMyEvents(userId) {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq("owner_id", userId).order("starts_at", { ascending: false });
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error" };
  return { status: "ok", events: (data || []).map(rowToEvent) };
}

// One event, whatever its state (posters and the admin can open their past/removed ones).
export async function fetchEvent(id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return { status: "ok", event: null };
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq("id", id).maybeSingle();
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error" };
  return { status: "ok", event: data ? rowToEvent(data) : null };
}

export async function uploadEventImage(userId, blob) {
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// `event` uses the app's shape. Returns { status, event } (the saved row) or { status, error }.
export async function insertEvent(event) {
  const { data, error } = await supabase
    .from(TABLE)
    .insert({
      event_type: event.type,
      title: event.title,
      description: event.description,
      starts_at: event.startsAt,
      ends_at: event.endsAt,
      time_zone: event.timeZone,
      venue: event.venue,
      city: event.city,
      latitude: event.lat ?? null,
      longitude: event.lng ?? null,
      price_cents: event.priceCents,
      host_name: event.hostName,
      link_url: event.linkUrl,
      link_label: event.linkLabel,
      image_url: event.imageUrl,
      sponsored: Boolean(event.sponsored),
    })
    .select(COLUMNS)
    .single();
  if (isMissing(error)) return { status: "unavailable" };
  if (error) return { status: "error", error: error.message };
  return { status: "ok", event: rowToEvent(data) };
}

// Admin: { sponsored } or { status: "removed" | "active" }. Posters: no effect on those (the
// database keeps the admin's values).
export async function updateEvent(id, patch) {
  const { data, error } = await supabase.from(TABLE).update(patch).eq("id", id).select(COLUMNS).maybeSingle();
  if (error) return { status: "error", error: error.message };
  return { status: data ? "ok" : "error", event: data ? rowToEvent(data) : null };
}

export async function deleteEvent(id) {
  const { error } = await supabase.from(TABLE).delete().eq("id", id);
  return error ? { status: "error", error: error.message } : { status: "ok" };
}
