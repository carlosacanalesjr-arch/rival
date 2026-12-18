"use client";

import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/app/lib/supabase";
import { useAuth } from "@/app/lib/AuthContext";
import { MAX_ACTIVE_EVENTS, MAX_DAYS_AHEAD, isTaperType, mergeRules } from "@/app/lib/taper/taperConfig";
import { activeEvents, daysBetween, isIsoDate, localToday } from "@/app/lib/taper/taperPlan";

// Members' events (supabase/migrations/20261231000000_member_events.sql) and the trainer's taper
// rules (Admin > Taper). Until the migration is run, events are kept on the member's own device
// (localStorage) and the rules come from app/lib/taper/taperConfig.js, so nothing breaks.

const MISSING_CODES = ["PGRST205", "PGRST202", "42P01", "42883"];
const isMissing = (error) => MISSING_CODES.includes(error?.code) || error?.status === 404;
const LOCAL_KEY = (userId) => `kairos_member_events_v1:${userId}`;
const COLUMNS =
  "id, program_id, event_type, event_date, name, location, link_url, explore_event_id, coach_note, coach_note_key, updated_at";

// ---- Store ----------------------------------------------------------------------------------
// events.status: "idle" | "loading" | "ready" | "error";  storage: "db" | "local"
// rules.status:  "idle" | "loading" | "ready" | "missing" | "error"
const SERVER_STATE = {
  userId: null,
  status: "idle",
  storage: "db",
  events: [],
  rulesStatus: "idle",
  overrides: {},
  allRules: mergeRules(),
};
let state = SERVER_STATE;
const listeners = new Set();
function update(patch) {
  state = { ...state, ...patch };
  listeners.forEach((cb) => cb());
}
const subscribe = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const getSnapshot = () => state;
const getServerSnapshot = () => SERVER_STATE;

const rowToEvent = (row) => ({
  id: row.id,
  type: row.event_type,
  date: row.event_date,
  programId: row.program_id || null,
  name: row.name || "",
  location: row.location || "",
  linkUrl: row.link_url || "",
  exploreEventId: row.explore_event_id || null,
  coachNote: row.coach_note || null,
  coachNoteKey: row.coach_note_key || null,
  updatedAt: row.updated_at || null,
});

const eventToRow = (e) => ({
  program_id: e.programId || null,
  event_type: e.type,
  event_date: e.date,
  name: e.name?.trim() || null,
  location: e.location?.trim() || null,
  link_url: e.linkUrl?.trim() || null,
  explore_event_id: e.exploreEventId || null,
});

const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

function readLocal(userId) {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_KEY(userId)) || "[]");
    return Array.isArray(list) ? list.filter((e) => e && e.id && isTaperType(e.type) && isIsoDate(e.date)) : [];
  } catch {
    return [];
  }
}
function writeLocal(userId, events) {
  try {
    localStorage.setItem(LOCAL_KEY(userId), JSON.stringify(events));
    return true;
  } catch {
    return false;
  }
}

let loadToken = 0;
export async function loadMemberEvents(userId, { force = false } = {}) {
  if (!userId) {
    update({ userId: null, status: "idle", events: [] });
    return;
  }
  if (!force && state.userId === userId && (state.status === "loading" || state.status === "ready")) return;
  const token = ++loadToken;
  update({ userId, status: "loading" });
  try {
    const { data, error } = await supabase.from("member_events").select(COLUMNS).order("event_date");
    if (token !== loadToken) return;
    if (error) {
      if (isMissing(error)) update({ status: "ready", storage: "local", events: readLocal(userId).sort(byDate) });
      else {
        console.error("Couldn't load events", error);
        update({ status: "error" });
      }
      return;
    }
    update({ status: "ready", storage: "db", events: (data || []).map(rowToEvent) });
  } catch (err) {
    if (token !== loadToken) return;
    console.error("Couldn't load events", err);
    update({ status: "error" });
  }
}

let rulesLoading = null;
export function loadTaperRules({ force = false } = {}) {
  if (rulesLoading && !force) return rulesLoading;
  if (!force && ["ready", "missing"].includes(state.rulesStatus)) return Promise.resolve();
  update({ rulesStatus: state.rulesStatus === "ready" ? "ready" : "loading" });
  rulesLoading = (async () => {
    try {
      const { data, error } = await supabase.from("taper_rules").select("event_type, rules");
      if (error) {
        update({ rulesStatus: isMissing(error) ? "missing" : "error" });
        return;
      }
      const overrides = Object.fromEntries((data || []).filter((r) => isTaperType(r.event_type)).map((r) => [r.event_type, r.rules]));
      update({ rulesStatus: "ready", overrides, allRules: mergeRules(overrides) });
    } catch {
      update({ rulesStatus: "error" });
    } finally {
      rulesLoading = null;
    }
  })();
  return rulesLoading;
}

// ---- Hooks ------------------------------------------------------------------------------------
export function useTaperRules() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    loadTaperRules();
  }, []);
  return { allRules: snap.allRules, overrides: snap.overrides, status: snap.rulesStatus };
}

// The signed-in member's events. { ready, events, storage, error, retry }
export function useMemberEvents() {
  const { user } = useAuth();
  const userId = user?.id || null;
  const snap = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    loadMemberEvents(userId);
    loadTaperRules();
  }, [userId]);
  const mine = Boolean(userId) && snap.userId === userId;
  return {
    ready: mine && snap.status === "ready",
    error: mine && snap.status === "error",
    events: mine ? snap.events : [],
    storage: snap.storage,
    allRules: snap.allRules,
    retry: () => loadMemberEvents(userId, { force: true }),
  };
}

// Today's date on this device ("YYYY-MM-DD"), or null while rendering on the server. Re-checked
// every minute, so a screen left open past midnight moves on.
function subscribeClock(cb) {
  const t = setInterval(cb, 60000);
  return () => clearInterval(t);
}
export function useToday() {
  return useSyncExternalStore(subscribeClock, () => localToday(), () => null);
}

// ---- Checking and saving ------------------------------------------------------------------------
// The first problem with an event the member filled in, or null. `editingId` skips that event in
// the 2-event count.
export function validateEvent(input, { today, events, allRules, editingId = null }) {
  if (!isTaperType(input.type)) return "Pick the event type.";
  if (!isIsoDate(input.date)) return "Pick the event date.";
  if (input.date < today) return "The event date is in the past.";
  if (daysBetween(today, input.date) > MAX_DAYS_AHEAD) return "Pick a date within the next year.";
  if (input.name && input.name.trim().length > 120) return "Keep the name under 120 characters.";
  if (input.location && input.location.trim().length > 200) return "Keep the location under 200 characters.";
  if (input.linkUrl && !/^https?:\/\/\S+$/i.test(input.linkUrl.trim())) return "The link should start with https://";
  const others = activeEvents(
    (events || []).filter((e) => e.id !== editingId),
    today,
    allRules
  );
  if (others.length >= MAX_ACTIVE_EVENTS) {
    return `You can have ${MAX_ACTIVE_EVENTS} events at a time. Remove one first (an event counts until its recovery days end).`;
  }
  return null;
}

const newId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function saveError(error) {
  if (error?.code === "P0001" || /too_many_events/.test(error?.message || "")) {
    return `You can have ${MAX_ACTIVE_EVENTS} upcoming events at a time. Remove one first.`;
  }
  console.error("Couldn't save the event", error);
  return "Couldn't save the event. Check your connection and try again.";
}

// Adds an event, or changes one when `input.id` is set. Returns { event } or { error }.
export async function saveMemberEvent(input) {
  const userId = state.userId;
  if (!userId || state.status !== "ready") return { error: "Your events are still loading. Try again in a moment." };
  const editing = input.id ? state.events.find((e) => e.id === input.id) : null;
  // A changed type, date or program needs a new AI note.
  const noteStillFits = editing && editing.type === input.type && editing.date === input.date && editing.programId === (input.programId || null);
  const clean = {
    type: input.type,
    date: input.date,
    programId: input.programId || null,
    name: input.name?.trim() || "",
    location: input.location?.trim() || "",
    linkUrl: input.linkUrl?.trim() || "",
    exploreEventId: input.exploreEventId || editing?.exploreEventId || null,
  };

  if (state.storage === "local") {
    const event = {
      ...(editing || {}),
      ...clean,
      id: editing?.id || newId(),
      coachNote: noteStillFits ? editing.coachNote : null,
      coachNoteKey: noteStillFits ? editing.coachNoteKey : null,
      updatedAt: new Date().toISOString(),
    };
    const events = [...state.events.filter((e) => e.id !== event.id), event].sort(byDate);
    if (!writeLocal(userId, events)) return { error: "This device's storage is full, so the event couldn't be saved." };
    update({ events });
    return { event };
  }

  const row = eventToRow(clean);
  if (!noteStillFits) Object.assign(row, { coach_note: null, coach_note_key: null });
  const query = editing
    ? supabase.from("member_events").update(row).eq("id", editing.id)
    : supabase.from("member_events").insert(row);
  const { data, error } = await query.select(COLUMNS).single();
  if (error) return { error: saveError(error) };
  const event = rowToEvent(data);
  update({ events: [...state.events.filter((e) => e.id !== event.id), event].sort(byDate) });
  return { event };
}

// Returns {} or { error }.
export async function removeMemberEvent(id) {
  const userId = state.userId;
  const existing = state.events.find((e) => e.id === id);
  if (!userId || !existing) return {};
  const events = state.events.filter((e) => e.id !== id);
  if (state.storage === "local") {
    writeLocal(userId, events);
    update({ events });
    return {};
  }
  const { error } = await supabase.from("member_events").delete().eq("id", id);
  if (error) {
    console.error("Couldn't remove the event", error);
    return { error: "Couldn't remove the event. Try again." };
  }
  update({ events });
  return {};
}

// Keeps an AI note with its event (best effort: the note still shows if this fails).
export async function saveCoachNote(id, note, key) {
  const userId = state.userId;
  const events = state.events.map((e) => (e.id === id ? { ...e, coachNote: note, coachNoteKey: key } : e));
  update({ events });
  if (state.storage === "local") writeLocal(userId, events);
  else {
    const { error } = await supabase.from("member_events").update({ coach_note: note, coach_note_key: key }).eq("id", id);
    if (error) console.error("Couldn't keep the coach note", error);
  }
}

// ---- Admin > Taper ----------------------------------------------------------------------------
// Saves one type's rules (already normalized). Returns {} or { error }.
export async function saveTaperRules(type, rules) {
  const { error } = await supabase.from("taper_rules").upsert({ event_type: type, rules }, { onConflict: "event_type" });
  if (error) {
    console.error("Couldn't save taper rules", error);
    return { error: isMissing(error) ? "Run the member_events migration in Supabase first." : "Couldn't save. Try again." };
  }
  const overrides = { ...state.overrides, [type]: rules };
  update({ overrides, allRules: mergeRules(overrides) });
  return {};
}

// Back to the defaults in taperConfig.js.
export async function resetTaperRules(type) {
  const { error } = await supabase.from("taper_rules").delete().eq("event_type", type);
  if (error) {
    console.error("Couldn't reset taper rules", error);
    return { error: "Couldn't reset. Try again." };
  }
  const overrides = { ...state.overrides };
  delete overrides[type];
  update({ overrides, allRules: mergeRules(overrides) });
  return {};
}
