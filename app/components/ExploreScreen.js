"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import SegmentedControl from "@/app/components/explore/SegmentedControl";
import EventCard from "@/app/components/explore/EventCard";
import DealCard from "@/app/components/explore/DealCard";
import EventsFilterBar, { DEFAULT_EVENT_FILTERS, useSavedEventFilters } from "@/app/components/explore/EventsFilterBar";
import { applyEventFilters } from "@/app/lib/eventDisplay";
import DealsFilterBar from "@/app/components/explore/DealsFilterBar";
import { useAuth } from "@/app/lib/AuthContext";
import { useEvents } from "@/app/lib/EventsContext";
import { useDeals } from "@/app/lib/DealsContext";
import { submitReport } from "@/app/lib/ReportsContext";
import SuggestEventSheet from "@/app/components/explore/SuggestEventSheet";

const SEGMENTS = ["Races & Events", "Deals"];

export default function ExploreScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { events, loaded: eventsLoaded, reportEvent, isEventHidden } = useEvents();
  const { deals, reportDeal, isDealHidden, hideDeal } = useDeals();

  const [segment, setSegment] = useState(SEGMENTS[0]);
  // Remembered on this device, so Explore opens with the member's last filters.
  const [eventFilters, setEventFilters] = useSavedEventFilters();
  // Only the admin posts events here. Kairos partners (Event Host) post from their partner area,
  // for the admin's approval; members suggest events (admin-only list).
  const canPost = Boolean(user?.isTrainer);
  const [suggesting, setSuggesting] = useState(false);
  const [dealFilters, setDealFilters] = useState({ category: "All", location: "" });

  // Excludes anything this member reported or marked "Not interested"; the filters do the rest
  // (applyEventFilters). Past events are already gone (EventsContext).
  const candidateEvents = useMemo(() => events.filter((e) => !isEventHidden(e.id, user?.email)), [events, isEventHidden, user?.email]);
  const visibleEvents = useMemo(() => applyEventFilters(candidateEvents, eventFilters), [candidateEvents, eventFilters]);
  const countEvents = useCallback((filters) => applyEventFilters(candidateEvents, filters).length, [candidateEvents]);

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
            <div className="px-4 pt-4">
              {canPost ? (
                <button
                  type="button"
                  onClick={() => router.push("/explore/events/new")}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-rival-red/50 bg-rival-red/10 text-sm font-bold text-rival-red hover:bg-rival-red/15"
                >
                  + Post an event
                </button>
              ) : (
                user && (
                  <button
                    type="button"
                    onClick={() => setSuggesting(true)}
                    className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-border-subtle text-sm font-bold text-foreground-secondary hover:border-border-strong"
                    data-testid="suggest-event"
                  >
                    💡 Suggest an event
                  </button>
                )
              )}
            </div>
            <div className="mt-4">
              <EventsFilterBar filters={eventFilters} onChange={setEventFilters} canSearchPlaces={Boolean(user)} countEvents={countEvents} />
            </div>
            <div className="space-y-3 px-4">
              {!eventsLoaded ? (
                <p className="mt-6 text-center text-sm text-muted-2">Loading events…</p>
              ) : visibleEvents.length === 0 ? (
                <div className="mt-6 text-center">
                  <p className="text-sm text-muted-2">{events.length === 0 ? "No upcoming events yet." : "No events match those filters."}</p>
                  {events.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEventFilters(DEFAULT_EVENT_FILTERS)}
                      className="mt-2 min-h-11 rounded-full border border-border-subtle px-4 text-xs font-bold text-foreground-secondary hover:border-border-strong"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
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
                      if (deal.source === "db") hideDeal(id, user?.email);
                      else reportDeal(id, reason, note);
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

      {suggesting && <SuggestEventSheet onClose={() => setSuggesting(false)} />}
      <BottomNav />
    </div>
  );
}
