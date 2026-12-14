"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/app/lib/AuthContext";
import {
  deleteEvent as dbDeleteEvent,
  fetchEvent,
  fetchLiveEvents,
  insertEvent,
  legacyToEvent,
  updateEvent,
  uploadEventImage,
} from "@/app/lib/exploreEvents";
import { isEventLive } from "@/app/lib/eventDisplay";
import { fetchApprovedOfficialEvents, fetchOfficialEvent, OFFICIAL_ID_PREFIX } from "@/app/lib/officialEvents";

// Explore > Races & Events. Events live in Supabase (app/lib/exploreEvents.js), shared by
// everyone. Until that migration is run, this falls back to the old on-device store below
// (localStorage), where a post is only seen on the device that made it.
//
// Official events (HYROX, marathons…) come from their own table once the admin approves them
// (app/lib/officialEvents.js) and are listed alongside, marked `official`. Nothing shows from
// there until its migration is run.
//
// Past events drop out on their own: the database only returns events that haven't ended, and the
// list is filtered again here so one that ends while the app is open disappears too.
const EventsContext = createContext(null);
const STORAGE_KEY = "rival_events_v1";
const HIDDEN_EVENTS_KEY = "rival_events_hidden_v1";

let cachedRaw;
// Sample events this app used to start with. Devices that opened Explore back then still have
// them saved, so they're filtered out of what's stored (real posts have generated ids).
const DEMO_EVENT_IDS = new Set(["ev1", "ev2", "ev3"]);
const NO_EVENTS = [];
const withoutDemo = (list) => (Array.isArray(list) ? list.filter((item) => !DEMO_EVENT_IDS.has(item?.id)) : NO_EVENTS);

let cachedEvents = NO_EVENTS;
const listeners = new Set();

function readRaw() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function getSnapshot() {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedEvents = raw ? withoutDemo(JSON.parse(raw)) : NO_EVENTS;
    } catch {
      cachedEvents = NO_EVENTS;
    }
  }
  return cachedEvents;
}

function getServerSnapshot() {
  return NO_EVENTS;
}

function subscribe(callback) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function writeEvents(nextEvents) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextEvents));
  } catch {
    // Storage full or unavailable — posts/reports just won't survive a reload.
  }
  cachedRaw = undefined;
  listeners.forEach((listener) => listener());
}

// "Not interested" is personal and silent (no notification to the host, not a report, not
// visible to admin) — so it's keyed per-email, same pattern as ContentGuidelinesModal's
// per-email ack map. Scoped to this content type only, same as DealsContext's separate store —
// there's no shared "business profile" record tying a host's events and deals together.
const EMPTY_HIDDEN = {};
let cachedHiddenRaw;
let cachedHiddenMap = EMPTY_HIDDEN;
const hiddenListeners = new Set();

function readHiddenRaw() {
  try {
    return localStorage.getItem(HIDDEN_EVENTS_KEY);
  } catch {
    return null;
  }
}

function getHiddenSnapshot() {
  const raw = readHiddenRaw();
  if (raw !== cachedHiddenRaw) {
    cachedHiddenRaw = raw;
    try {
      cachedHiddenMap = raw ? JSON.parse(raw) : EMPTY_HIDDEN;
    } catch {
      cachedHiddenMap = EMPTY_HIDDEN;
    }
  }
  return cachedHiddenMap;
}

function getHiddenServerSnapshot() {
  return EMPTY_HIDDEN;
}

function subscribeHidden(callback) {
  hiddenListeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    hiddenListeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function writeHiddenMap(next) {
  try {
    localStorage.setItem(HIDDEN_EVENTS_KEY, JSON.stringify(next));
  } catch {
    // Storage full or unavailable — the hide just won't survive a reload.
  }
  cachedHiddenRaw = undefined;
  hiddenListeners.forEach((listener) => listener());
}

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

export function EventsProvider({ children }) {
  const { user } = useAuth();
  const localEvents = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const hiddenMap = useSyncExternalStore(subscribeHidden, getHiddenSnapshot, getHiddenServerSnapshot);
  // { mode: "loading" | "db" | "local", events } — "local" until the migration is run.
  const [remote, setRemote] = useState({ mode: "loading", events: [] });
  const [official, setOfficial] = useState([]);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    const result = await fetchLiveEvents();
    if (result.status === "ok") setRemote({ mode: "db", events: result.events });
    else if (result.status === "unavailable") setRemote({ mode: "local", events: [] });
    else setRemote((prev) => (prev.mode === "loading" ? { mode: "db", events: [] } : prev));
    const approved = await fetchApprovedOfficialEvents();
    if (approved.status === "ok") setOfficial(approved.events);
  }, []);

  // Load on start and again when the account changes (posters and the admin can see more).
  useEffect(() => {
    let cancelled = false;
    fetchLiveEvents().then((result) => {
      if (cancelled) return;
      if (result.status === "ok") setRemote({ mode: "db", events: result.events });
      else if (result.status === "unavailable") setRemote({ mode: "local", events: [] });
      else setRemote({ mode: "db", events: [] });
    });
    fetchApprovedOfficialEvents().then((result) => {
      if (!cancelled) setOfficial(result.status === "ok" ? result.events : []);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Once a minute, so an event that ends while the app is open drops out.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  const mode = remote.mode;
  const events = useMemo(() => {
    const posted = mode === "local" ? localEvents.map(legacyToEvent) : remote.events;
    return [...posted, ...official]
      .filter((e) => e.status !== "removed" && isEventLive(e, now))
      .sort((a, b) => (a.startsAt || "").localeCompare(b.startsAt || ""));
  }, [mode, localEvents, remote.events, official, now]);

  // Business accounts and the admin. `event` is the app's shape without id/ownerId; `image` is a
  // cropped JPEG blob or null. Goes live right away; moderation is by report. Returns
  // { ok, event } or { ok: false, error }.
  const addEvent = async (event, image) => {
    if (!user) return { ok: false, error: "Sign in to post events." };
    if (mode === "local") {
      const saved = {
        ...event,
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        status: "approved",
        reports: [],
        createdAt: new Date().toISOString(),
        postedByEmail: user.email,
        imageUrl: image ? await blobToDataUrl(image) : null,
      };
      writeEvents([saved, ...localEvents]);
      return { ok: true, event: legacyToEvent(saved) };
    }
    try {
      const imageUrl = image ? await uploadEventImage(user.id, image) : null;
      const result = await insertEvent({ ...event, imageUrl });
      if (result.status !== "ok") return { ok: false, error: result.error || "Couldn't post the event. Try again." };
      setRemote((prev) => ({ ...prev, events: [...prev.events, result.event] }));
      return { ok: true, event: result.event };
    } catch (err) {
      return { ok: false, error: err.message || "Couldn't upload the image. Try again." };
    }
  };

  // Reporting hides the event for the member who reported it; the report itself goes to Admin >
  // Reports (submitReport, called by the screens), where the admin can remove the event for all.
  const reportEvent = (id, email) => {
    if (mode === "local") {
      writeEvents(localEvents.map((e) => (e.id === id ? { ...e, status: "reported" } : e)));
      return;
    }
    hideEvent(id, email);
  };

  function hideEvent(eventId, email) {
    if (!email || !eventId) return;
    const current = hiddenMap[email] || [];
    if (current.includes(eventId)) return;
    writeHiddenMap({ ...hiddenMap, [email]: [...current, eventId] });
  }

  // Admin: paid promotion on/off, or remove an event for everyone (moderation).
  const setSponsored = async (id, sponsored) => {
    const result = await updateEvent(id, { sponsored });
    if (result.status === "ok") setRemote((prev) => ({ ...prev, events: prev.events.map((e) => (e.id === id ? result.event : e)) }));
    return result;
  };

  const removeEvent = async (id) => {
    if (mode === "local") {
      writeEvents(localEvents.filter((e) => e.id !== id));
      return { status: "ok" };
    }
    const result = await updateEvent(id, { status: "removed" });
    if (result.status === "ok") setRemote((prev) => ({ ...prev, events: prev.events.filter((e) => e.id !== id) }));
    return result;
  };

  // The poster (or admin) deletes their own event.
  const deleteEvent = async (id) => {
    if (mode === "local") return removeEvent(id);
    const result = await dbDeleteEvent(id);
    if (result.status === "ok") setRemote((prev) => ({ ...prev, events: prev.events.filter((e) => e.id !== id) }));
    return result;
  };

  const value = {
    events,
    loaded: mode !== "loading",
    mode,
    // Old on-device posts, for the business dashboard's "Your events" while in "local" mode.
    localEvents: mode === "local" ? localEvents.map(legacyToEvent) : [],
    refresh,
    addEvent,
    reportEvent,
    getEvent: (id) => events.find((e) => e.id === id),
    // Looks up one event that isn't in the live list (ended, removed, or not approved yet).
    fetchAnyEvent: (id) => (String(id).startsWith(OFFICIAL_ID_PREFIX) ? fetchOfficialEvent(id) : fetchEvent(id)),
    hideEvent,
    isEventHidden: (eventId, email) => Boolean(email && (hiddenMap[email] || []).includes(eventId)),
    setSponsored,
    removeEvent,
    deleteEvent,
  };

  return <EventsContext.Provider value={value}>{children}</EventsContext.Provider>;
}

export function useEvents() {
  const ctx = useContext(EventsContext);
  if (!ctx) {
    throw new Error("useEvents must be used within an EventsProvider");
  }
  return ctx;
}
