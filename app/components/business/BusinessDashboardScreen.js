"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/lib/AuthContext";
import { useEvents } from "@/app/lib/EventsContext";
import { useDeals } from "@/app/lib/DealsContext";
import SegmentedControl from "@/app/components/explore/SegmentedControl";
import PostEventForm from "@/app/components/business/PostEventForm";
import PostDealForm from "@/app/components/business/PostDealForm";
import { fetchMyEvents } from "@/app/lib/exploreEvents";
import { formatEventWhen, isEventLive } from "@/app/lib/eventDisplay";

const SEGMENTS = ["Post an Event", "Post a Deal"];

const STATUS_STYLE = {
  approved: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  live: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  sponsored: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  ended: "border-border-subtle bg-surface-raised text-muted",
  reported: "border-rival-red/40 bg-rival-red/10 text-rival-red",
  removed: "border-rival-red/40 bg-rival-red/10 text-rival-red",
};

// Live / Sponsored / Ended / Removed for one of the business's own events.
const eventStatus = (e) => (e.status === "removed" ? "removed" : e.status === "reported" ? "reported" : !isEventLive(e) ? "ended" : e.sponsored ? "sponsored" : "live");

function MyEventsList({ items }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-bold text-foreground">Your events</h3>
      <div className="mt-2 space-y-2">
        {items.map((e) => (
          <Link
            key={e.id}
            href={`/explore/events/${e.id}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface p-3 hover:border-border-strong"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-foreground-secondary">{e.title}</span>
              <span className="block truncate text-[11px] text-muted-2">{formatEventWhen(e)}</span>
            </span>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_STYLE[eventStatus(e)]}`}>
              {eventStatus(e)}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function MyPostsList({ title, items, labelKey }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-bold text-foreground">{title}</h3>
      <div className="mt-2 space-y-2">
        {items.map((item) => (
          <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface p-3">
            <p className="min-w-0 flex-1 truncate text-sm text-foreground-secondary">{item[labelKey]}</p>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_STYLE[item.status] || STATUS_STYLE.approved}`}>
              {item.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function BusinessDashboardScreen() {
  const { user } = useAuth();
  const { mode, localEvents, events } = useEvents();
  // Every event this business posted, past and removed ones too (from the database).
  const [mine, setMine] = useState(null);
  const { deals } = useDeals();
  const [segment, setSegment] = useState(SEGMENTS[0]);

  // Reload after a post (the live list changes) so the new one shows here.
  useEffect(() => {
    if (mode !== "db") return;
    let cancelled = false;
    fetchMyEvents(user.id).then((r) => {
      if (!cancelled && r.status === "ok") setMine(r.events);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, user.id, events]);
  const myEvents = useMemo(
    () => (mode === "local" ? localEvents.filter((e) => e.postedByEmail === user.email) : mine || []),
    [mode, localEvents, mine, user.email]
  );
  const myDeals = useMemo(() => deals.filter((d) => d.postedByEmail === user.email), [deals, user.email]);

  return (
    <div>
      <h1 className="text-xl font-extrabold text-foreground">Business Dashboard</h1>
      <p className="mt-1 text-sm text-muted">Post races, events, and deals for {user.businessName}.</p>
      <Link
        href="/shop/manage"
        className="mt-3 flex items-center justify-between rounded-2xl border border-border-subtle bg-surface px-4 py-3 text-sm font-bold text-foreground hover:border-border-strong"
      >
        <span>
          Ad banners
          <span className="block text-[11px] font-normal text-muted-2">Promote your business on the home screen.</span>
        </span>
        <span className="text-rival-red">→</span>
      </Link>

      <div className="mt-4">
        <SegmentedControl options={SEGMENTS} selected={segment} onSelect={setSegment} />
      </div>

      <div className="mt-4">{segment === "Post an Event" ? <PostEventForm /> : <PostDealForm />}</div>

      <MyEventsList items={myEvents} />
      <MyPostsList title="Your deals" items={myDeals} labelKey="title" />
    </div>
  );
}
