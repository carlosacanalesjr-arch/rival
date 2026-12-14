"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import officialEventsFile from "@/data/official-events.json";
import { eventTypeLabel } from "@/app/lib/eventTypes";
import { useEvents } from "@/app/lib/EventsContext";
import {
  fetchAllOfficialEvents,
  importOfficialEvents,
  OFFICIAL_ID_PREFIX,
  readOfficialEventsFile,
  setOfficialStatus,
  siteName,
} from "@/app/lib/officialEvents";

// Admin > Events: the review queue for official events. Opening it imports anything new in
// data/official-events.json as "pending" (duplicates — same name, start date and city — are
// skipped, including ones already approved or rejected). Approve or reject with one tap; only
// approved events show to members in Explore.

const TABS = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

const FILE = readOfficialEventsFile(officialEventsFile);

function formatDates(start, end) {
  const fmt = (ymd, withYear) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
  };
  if (!end || end === start) return fmt(start, true);
  return `${fmt(start, start.slice(0, 4) !== end.slice(0, 4))} – ${fmt(end, true)}`;
}

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Loads the queue after importing the file. { status: "ok", events, added } or
// { status: "unavailable" } / { status: "error", error }.
async function importThenLoad() {
  const imported = await importOfficialEvents(FILE.rows);
  if (imported.status === "unavailable") return { status: "unavailable" };
  const loaded = await fetchAllOfficialEvents();
  if (loaded.status !== "ok") return loaded;
  return {
    status: "ok",
    events: loaded.events,
    added: imported.status === "ok" ? imported.added : 0,
    importError: imported.status === "error" ? imported.error : null,
  };
}

function ExternalLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center text-xs font-semibold text-sky-400 underline">
      {children} ↗
    </a>
  );
}

function OfficialEventCard({ event, today, onSetStatus }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const ended = event.endDate < today;

  const decide = async (status) => {
    setBusy(status);
    setError(null);
    const result = await onSetStatus(event.id, status);
    if (result.status !== "ok") {
      setError(result.error || "Couldn't save that. Try again.");
      setBusy(null);
    }
  };

  const button = (status, label, style) => (
    <button
      type="button"
      disabled={Boolean(busy)}
      onClick={() => decide(status)}
      className={`min-h-11 flex-1 rounded-full text-xs font-bold disabled:opacity-50 ${style}`}
    >
      {busy === status ? "Saving…" : label}
    </button>
  );

  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold text-rival-red">{eventTypeLabel(event.type)}</span>
        {ended && <span className="rounded-full bg-surface-raised px-2 py-0.5 text-[10px] font-bold text-muted">Ended</span>}
      </div>
      <p className="mt-1.5 text-sm font-bold text-foreground">{event.name}</p>
      <p className="mt-0.5 text-xs text-muted">{formatDates(event.startDate, event.endDate)}</p>
      <p className="text-xs text-muted">{[event.city, event.country].filter(Boolean).join(", ")}</p>
      <div className="mt-1 flex flex-wrap gap-x-4">
        <ExternalLink href={event.registrationUrl}>Registration · {siteName(event.registrationUrl)}</ExternalLink>
        <ExternalLink href={event.sourceUrl}>Source · {siteName(event.sourceUrl)}</ExternalLink>
      </div>
      <div className="mt-2 flex gap-2">
        {event.status !== "approved" && button("approved", "Approve", "bg-emerald-600 text-white hover:bg-emerald-500")}
        {event.status !== "rejected" && button("rejected", "Reject", "border border-rival-red/50 text-rival-red")}
        {event.status !== "pending" && button("pending", "Back to pending", "border border-border-subtle text-foreground-secondary")}
      </div>
      {event.status === "approved" && !ended && (
        <Link href={`/explore/events/${OFFICIAL_ID_PREFIX}${event.id}`} className="mt-1 inline-flex min-h-9 items-center text-xs font-semibold text-muted-2 underline">
          View in Explore
        </Link>
      )}
      {error && <p className="mt-1 text-xs text-rival-red">{error}</p>}
    </div>
  );
}

export default function AdminOfficialEvents() {
  const { refresh } = useEvents();
  // { status: "loading" | "ok" | "unavailable" | "error", events, added, importError, error }
  const [state, setState] = useState({ status: "loading", events: [] });
  const [tab, setTab] = useState("pending");
  const today = useMemo(() => todayYmd(), []);

  useEffect(() => {
    let cancelled = false;
    importThenLoad().then((result) => {
      if (!cancelled) setState({ events: [], ...result });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const reload = useCallback(() => {
    setState((prev) => ({ ...prev, status: "loading" }));
    importThenLoad().then((result) => setState({ events: [], ...result }));
  }, []);

  const onSetStatus = useCallback(
    async (id, status) => {
      const result = await setOfficialStatus(id, status);
      if (result.status === "ok") {
        setState((prev) => ({ ...prev, events: prev.events.map((e) => (e.id === id ? result.event : e)) }));
        refresh();
      }
      return result;
    },
    [refresh]
  );

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0 };
    for (const e of state.events) c[e.status] = (c[e.status] || 0) + 1;
    return c;
  }, [state.events]);

  // Upcoming first (soonest first), then ended ones (most recent first).
  const shown = useMemo(() => {
    const list = state.events.filter((e) => e.status === tab);
    const upcoming = list.filter((e) => e.endDate >= today);
    const ended = list.filter((e) => e.endDate < today).reverse();
    return [...upcoming, ...ended];
  }, [state.events, tab, today]);

  return (
    <div>
      <h1 className="text-lg font-extrabold text-foreground">Official events</h1>
      <p className="mt-1 text-xs text-muted">
        Big events (HYROX, DEKA, Spartan, major marathons) from <code className="text-foreground-secondary">data/official-events.json</code>{" "}
        land here as pending. Only approved ones show to members in Explore.
      </p>

      <div className="mt-3 rounded-xl border border-border-subtle bg-surface p-3 text-xs text-muted">
        <p>
          In the file: <span className="font-bold text-foreground">{FILE.rows.length}</span> event{FILE.rows.length === 1 ? "" : "s"} ready to import
          {state.status === "ok" && (
            <>
              {" "}
              · <span className="font-bold text-foreground">{state.added}</span> new added to pending just now
            </>
          )}
          {FILE.duplicates > 0 && <> · {FILE.duplicates} duplicate{FILE.duplicates === 1 ? "" : "s"} in the file skipped</>}
        </p>
        {FILE.invalid.length > 0 && (
          <div className="mt-2">
            <p className="font-bold text-amber-500">Skipped (fix in the file):</p>
            <ul className="mt-1 list-disc pl-4">
              {FILE.invalid.map((item, i) => (
                <li key={i}>
                  {item.name}: {item.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
        {state.importError && <p className="mt-2 text-rival-red">Couldn&apos;t import the file: {state.importError}</p>}
      </div>

      {state.status === "loading" && <p className="mt-6 text-center text-sm text-muted-2">Loading…</p>}

      {state.status === "unavailable" && (
        <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-500">
          The official events table isn&apos;t set up yet. Run{" "}
          <code>supabase/migrations/20261224000000_official_events.sql</code> in Supabase, then reopen this page to import
          and review. Until then members don&apos;t see any official events.
        </div>
      )}

      {state.status === "error" && (
        <div className="mt-4 text-center">
          <p className="text-sm text-rival-red">Couldn&apos;t load official events{state.error ? `: ${state.error}` : "."}</p>
          <button type="button" onClick={reload} className="mt-2 min-h-11 rounded-full border border-border-subtle px-4 text-xs font-bold text-foreground-secondary">
            Try again
          </button>
        </div>
      )}

      {state.status === "ok" && (
        <>
          <div className="mt-4 flex gap-2" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`min-h-11 flex-1 rounded-full border text-xs font-bold ${
                  tab === t.id ? "border-rival-red bg-rival-red/15 text-rival-red" : "border-border-subtle bg-surface text-muted"
                }`}
              >
                {t.label} ({counts[t.id]})
              </button>
            ))}
          </div>
          <div className="mt-3 space-y-3">
            {shown.length === 0 ? (
              <p className="mt-6 text-center text-sm text-muted-2">
                {tab === "pending" ? "Nothing waiting for review." : `No ${tab} events.`}
              </p>
            ) : (
              shown.map((event) => <OfficialEventCard key={event.id} event={event} today={today} onSetStatus={onSetStatus} />)
            )}
          </div>
        </>
      )}
    </div>
  );
}
