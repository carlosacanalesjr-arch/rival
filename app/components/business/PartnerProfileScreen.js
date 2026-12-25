"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/app/components/TopBar";
import BottomNav from "@/app/components/BottomNav";
import EventCard from "@/app/components/explore/EventCard";
import DealCard from "@/app/components/explore/DealCard";
import { initials, bizCall } from "@/app/lib/businessClient";
import { useAuth } from "@/app/lib/AuthContext";
import { useEvents } from "@/app/lib/EventsContext";
import { useDeals } from "@/app/lib/DealsContext";
import { submitReport } from "@/app/lib/ReportsContext";

// A Kairos partner's page: logo, name, about, website, and their upcoming events and live deals.
export default function PartnerProfileScreen({ id }) {
  const router = useRouter();
  const { user } = useAuth();
  const { reportEvent, isEventHidden } = useEvents();
  const { hideDeal, isDealHidden } = useDeals();
  const [state, setState] = useState({ loading: true });
  const report = (kind, item, reason, note) =>
    submitReport({ kind, itemId: item.id, itemLabel: item.title, reason, details: note || null, reporterEmail: user?.email || null });

  useEffect(() => {
    let live = true;
    bizCall(`/api/partners/${encodeURIComponent(id)}`).then((r) => live && setState({ loading: false, ...r }));
    return () => {
      live = false;
    };
  }, [id]);

  const p = state.profile;
  let body;
  if (state.loading) body = <p className="mt-10 text-center text-sm text-muted-2">Loading…</p>;
  else if (!state.ok || !p)
    body = (
      <div className="mt-10 text-center">
        <p className="text-base font-bold text-foreground">This page isn&apos;t available</p>
        <button type="button" onClick={() => router.push("/explore")} className="btn btn-primary mt-4">
          Back to Explore
        </button>
      </div>
    );
  else
    body = (
      <div className="space-y-6" data-testid="partner-profile">
        <div className="flex items-center gap-4">
          <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-raised text-xl font-extrabold text-muted">
            {p.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.logoUrl} alt={`${p.businessName} logo`} className="h-full w-full object-cover" />
            ) : (
              initials(p.businessName)
            )}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold text-foreground" data-testid="partner-name">
              {p.businessName}
            </h1>
            <p className="text-xs text-muted-2">{[p.businessType, p.city].filter(Boolean).join(" · ")}</p>
            <span className="mt-1 inline-block rounded-full bg-rival-red/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rival-red">
              Kairos partner
            </span>
          </div>
        </div>
        {p.about && <p className="whitespace-pre-line text-sm leading-relaxed text-foreground-secondary">{p.about}</p>}
        {p.website && (
          <a
            href={p.website}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="btn btn-secondary w-full"
            data-testid="partner-website"
          >
            Visit website ↗
          </a>
        )}
        <section>
          <h2 className="text-base font-bold text-foreground">Upcoming events</h2>
          {state.events.length === 0 ? (
            <p className="mt-1 text-sm text-muted-2">No upcoming events right now.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {state.events
                .filter((e) => !isEventHidden(e.id, user?.email))
                .map((e) => (
                  <EventCard
                    key={e.id}
                    event={e}
                    onOpen={(eid) => router.push(`/explore/events/${eid}`)}
                    onReport={(eid, reason, note) => {
                      reportEvent(eid, user?.email);
                      report("event", e, reason, note);
                    }}
                  />
                ))}
            </div>
          )}
        </section>
        <section>
          <h2 className="text-base font-bold text-foreground">Deals</h2>
          {state.deals.length === 0 ? (
            <p className="mt-1 text-sm text-muted-2">No deals right now.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {state.deals
                .filter((d) => !isDealHidden(d.id, user?.email))
                .map((d) => (
                  <DealCard
                    key={d.id}
                    deal={d}
                    onOpen={(did) => router.push(`/explore/deals/${did}`)}
                    onReport={(did, reason, note) => {
                      hideDeal(did, user?.email);
                      report("deal", d, reason, note);
                    }}
                  />
                ))}
            </div>
          )}
        </section>
      </div>
    );

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <TopBar />
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-24 pt-5">{body}</main>
      <BottomNav />
    </div>
  );
}
