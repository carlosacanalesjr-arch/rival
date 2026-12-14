"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import SegmentedControl from "@/app/components/explore/SegmentedControl";
import EventCard from "@/app/components/explore/EventCard";
import DealCard from "@/app/components/explore/DealCard";
import EventsFilterBar, { DEFAULT_EVENT_FILTERS } from "@/app/components/explore/EventsFilterBar";
import { matchesDateFilter, milesBetween } from "@/app/lib/eventDisplay";
import DealsFilterBar from "@/app/components/explore/DealsFilterBar";
import { useAuth } from "@/app/lib/AuthContext";
import { useEvents } from "@/app/lib/EventsContext";
import { useDeals } from "@/app/lib/DealsContext";
import { submitReport } from "@/app/lib/ReportsContext";

const SEGMENTS = ["Races & Events", "Deals"];

// Text match on the event's city or venue, for a typed location that wasn't picked from the list.
function matchesLocationText(event, text) {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  return `${event.city} ${event.venue}`.toLowerCase().includes(q);
}

export default function ExploreScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { events, loaded: eventsLoaded, reportEvent, isEventHidden } = useEvents();
  const { deals, reportDeal, isDealHidden } = useDeals();

  const [segment, setSegment] = useState(SEGMENTS[0]);
  const [eventFilters, setEventFilters] = useState(DEFAULT_EVENT_FILTERS);
  // Business accounts and the admin post events.
  const canPost = Boolean(user?.isBusiness || user?.isTrainer);
  const [dealFilters, setDealFilters] = useState({ category: "All", location: "" });

  // Excludes anything this member reported or marked "Not interested", then applies the filters.
  // Past events are already gone (EventsContext). With a place and a distance picked, only events
  // with a known location within that distance show, each with its distance. Sponsored (paid)
  // business events are placed first; the rest stay soonest first.
  const visibleEvents = useMemo(() => {
    const { type, date, source, locationText, point, distance } = eventFilters;
    const list = events
      .filter((e) => !isEventHidden(e.id, user?.email))
      .filter((e) => source === "all" || (source === "official") === Boolean(e.official))
      .filter((e) => type === "all" || e.type === type)
      .filter((e) => matchesDateFilter(e, date))
      .map((e) => ({
        event: e,
        miles: point && Number.isFinite(e.lat) && Number.isFinite(e.lng) ? milesBetween(point, e) : null,
      }))
      .filter(({ event, miles }) => (point ? !distance || (miles != null && miles <= distance) : matchesLocationText(event, locationText)));
    return [...list.filter(({ event }) => event.sponsored), ...list.filter(({ event }) => !event.sponsored)];
  }, [events, eventFilters, isEventHidden, user?.email]);

  const visibleDeals = useMemo(
    () =>
      deals.filter((d) => {
        if (d.status === "reported") return false;
        if (isDealHidden(d.id, user?.email)) return false;
        if (dealFilters.category !== "All" && d.category !== dealFilters.category) return false;
        if (dealFilters.location && !d.location.toLowerCase().includes(dealFilters.location.toLowerCase())) return false;
        return true;
      }),
    [deals, dealFilters, isDealHidden, user?.email]
  );

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />

      <main className="mx-auto w-full max-w-md flex-1 pb-24">
        <div className="px-4 pt-5">
          <h1 className="text-xl font-extrabold text-foreground">Explore</h1>
          <p className="mt-1 text-sm text-muted">Races, expos, wellness events, workshops, and deals near you.</p>
        </div>

        <div className="px-4 pt-4">
          <SegmentedControl options={SEGMENTS} selected={segment} onSelect={setSegment} />
        </div>

        {segment === "Races & Events" ? (
          <>
            {canPost && (
              <div className="px-4 pt-4">
                <button
                  type="button"
                  onClick={() => router.push("/explore/events/new")}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-rival-red/50 bg-rival-red/10 text-sm font-bold text-rival-red hover:bg-rival-red/15"
                >
                  + Post an event
                </button>
              </div>
            )}
            <div className="mt-4">
              <EventsFilterBar filters={eventFilters} onChange={setEventFilters} canSearchPlaces={Boolean(user)} />
            </div>
            <div className="space-y-3 px-4">
              {!eventsLoaded ? (
                <p className="mt-6 text-center text-sm text-muted-2">Loading events…</p>
              ) : visibleEvents.length === 0 ? (
                <p className="mt-6 text-center text-sm text-muted-2">
                  {events.length === 0 ? "No upcoming events yet." : "No events match those filters."}
                </p>
              ) : (
                visibleEvents.map(({ event, miles }) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    distance={miles}
                    onOpen={(id) => router.push(`/explore/events/${id}`)}
                    onReport={(id, reason, note) => {
                      reportEvent(id, user?.email);
                      submitReport({
                        kind: "event",
                        itemId: id,
                        itemLabel: event.title,
                        reason,
                        details: note || null,
                        reporterEmail: user?.email || null,
                      });
                    }}
                  />
                ))
              )}
            </div>
          </>
        ) : (
          <>
            <div className="mt-4">
              <DealsFilterBar filters={dealFilters} onChange={setDealFilters} />
            </div>
            <div className="space-y-3 px-4">
              {visibleDeals.length === 0 ? (
                <p className="mt-6 text-center text-sm text-muted-2">
                  {deals.length === 0 ? "No deals posted yet." : "No deals match those filters."}
                </p>
              ) : (
                visibleDeals.map((deal) => (
                  <DealCard
                    key={deal.id}
                    deal={deal}
                    onOpen={(id) => router.push(`/explore/deals/${id}`)}
                    onReport={(id, reason, note) => {
                      reportDeal(id, reason, note);
                      submitReport({
                        kind: "deal",
                        itemId: id,
                        itemLabel: deal.title,
                        reason,
                        details: note || null,
                        reporterEmail: user?.email || null,
                      });
                    }}
                  />
                ))
              )}
            </div>
          </>
        )}
      </main>

      <BottomNav />
    </div>
  );
}
