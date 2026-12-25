"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { authFetch } from "@/app/lib/authFetch";
import { eventFormatLabel } from "@/app/lib/business";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/lib/AuthContext";
import { useEvents } from "@/app/lib/EventsContext";
import { submitReport } from "@/app/lib/ReportsContext";
import ReportModal from "@/app/components/explore/ReportModal";
import EventTypeArt from "@/app/components/explore/EventTypeArt";
import { siteName } from "@/app/lib/officialEvents";
import { eventTypeLabel } from "@/app/lib/eventTypes";
import { formatEventLocation, formatEventPrice, formatEventWhen, isEventLive } from "@/app/lib/eventDisplay";
import CompetingButton from "@/app/components/taper/CompetingButton";
import ShareEventButton from "@/app/components/explore/ShareEvent";

function BackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function InfoTile({ label, value }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <p className="text-[10px] uppercase tracking-wide text-muted-2">{label}</p>
      <p className="mt-1 text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

export default function EventDetailScreen({ id }) {
  const router = useRouter();
  const { user } = useAuth();
  const { getEvent, fetchAnyEvent, reportEvent, hideEvent, loaded, mode, setSponsored, removeEvent, deleteEvent } = useEvents();
  const listed = getEvent(id);
  // Not in the live list: a past or removed event its poster or the admin opened, or one that
  // isn't loaded yet; or an official event that isn't approved (the admin previewing it).
  // { id, event } once looked up.
  const [fetched, setFetched] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [reported, setReported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adminError, setAdminError] = useState(null);

  const isOfficialId = id.startsWith("official-");
  const canFetch = loaded && (mode === "db" || isOfficialId);

  useEffect(() => {
    if (listed || !canFetch) return;
    let cancelled = false;
    fetchAnyEvent(id).then((r) => {
      if (!cancelled) setFetched({ id, event: r.event || null });
    });
    return () => {
      cancelled = true;
    };
  }, [listed, canFetch, fetchAnyEvent, id]);

  const event = listed || (fetched?.id === id ? fetched.event : null);
  const isAdmin = Boolean(user?.isTrainer);
  const isPoster = Boolean(user && event && (event.ownerId ? event.ownerId === user.id : event.postedByEmail === user.email));

  // One view per member per day, for the host's numbers (live, shared events only; not the
  // host's own visits).
  const countView = Boolean(event && event.source !== "local" && (event.status === "active" || event.official) && !isPoster);
  useEffect(() => {
    if (!countView) return;
    authFetch(`/api/events/${id}/view`, { method: "POST" }).catch(() => {});
  }, [countView, id]);

  if (!event && (!loaded || (canFetch && fetched?.id !== id))) {
    return <div className="min-h-screen bg-background" />;
  }

  if (!event) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-lg font-bold text-foreground">This event isn&apos;t available</p>
        <p className="text-sm text-muted-2">It may have ended or been removed.</p>
        <button
          onClick={() => router.push("/explore")}
          className="min-h-11 rounded-full bg-rival-red px-5 text-sm font-bold text-white"
        >
          Back to Explore
        </button>
      </div>
    );
  }

  const price = formatEventPrice(event);
  const location = formatEventLocation(event);
  const ended = !isEventLive(event);
  const official = Boolean(event.official);

  const adminAction = async (fn) => {
    setBusy(true);
    setAdminError(null);
    const result = await fn();
    setBusy(false);
    if (result?.status !== "ok") setAdminError(result?.error || "That didn't work. Try again.");
    return result;
  };

  const handleNotInterested = () => {
    hideEvent(event.id, user?.email);
    router.push("/explore");
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border-subtle bg-background/90 px-4 py-3 backdrop-blur">
        <button onClick={() => router.back()} aria-label="Back" className="flex h-11 w-11 items-center justify-center text-foreground-secondary hover:text-foreground">
          <BackIcon />
        </button>
        <h1 className="truncate text-base font-bold text-foreground">{event.title}</h1>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 pb-28">
        <div className="relative h-44 w-full overflow-hidden bg-surface-raised">
          {official ? (
            <EventTypeArt type={event.type} size="lg" />
          ) : event.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- runtime data URLs, not static assets
            <img src={event.imageUrl} alt={event.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-3">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="m21 15-5-5L5 21" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          )}
        </div>

        <div className="relative border-b border-border-subtle bg-surface px-4 pb-5 pt-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rival-red to-orange-500" aria-hidden />
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-block rounded-full bg-rival-red/15 px-2.5 py-1 text-[11px] font-bold text-rival-red">
              {eventFormatLabel(event.format) || eventTypeLabel(event.type)}
            </span>
            {(event.status === "pending" || event.status === "rejected") && (
              <span className="inline-block rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-500" data-testid="event-review-status">
                {event.status === "rejected" ? "Not approved" : "Waiting for approval"}
              </span>
            )}
            {official && (
              <span className="inline-block rounded-full bg-sky-500/15 px-2.5 py-1 text-[11px] font-bold text-sky-400">Official event</span>
            )}
            {official && event.officialStatus !== "approved" && (
              <span className="inline-block rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-500">
                {event.officialStatus === "rejected" ? "Rejected" : "Pending review"}
              </span>
            )}
            {event.sponsored && (
              <span className="inline-block rounded-full bg-surface-raised px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-muted">
                Sponsored
              </span>
            )}
            {(ended || event.status === "removed") && (
              <span className="inline-block rounded-full bg-surface-raised px-2.5 py-1 text-[11px] font-bold text-muted">
                {event.status === "removed" ? "Removed" : "Ended"}
              </span>
            )}
          </div>
          <div className="mt-3 flex items-start justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-foreground">{event.title}</h2>
            {!ended && <ShareEventButton event={event} className="shrink-0" />}
          </div>
          {event.description && <p className="mt-3 text-sm leading-relaxed text-muted">{event.description}</p>}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <InfoTile label="When" value={formatEventWhen(event)} />
            <InfoTile label="Price" value={price || (official ? "See official site" : "See link")} />
            {location && (
              <div className="col-span-2">
                <InfoTile label="Location" value={location} />
              </div>
            )}
          </div>
        </div>

        {!ended && event.status !== "removed" && (
          <section className="mt-5 px-4">
            <CompetingButton event={event} />
          </section>
        )}

        <section className="mt-6 px-4">
          {official ? (
            <>
              <h3 className="text-base font-bold text-foreground">Official event</h3>
              <div className="mt-3 rounded-2xl border border-border-subtle bg-surface p-4 text-sm">
                <p className="text-muted">
                  Registration, prices and details are on the organizer&apos;s official site. Kairos isn&apos;t the organizer.
                </p>
                <p className="mt-2 text-foreground">
                  Official site: <span className="font-bold">{siteName(event.linkUrl)}</span>
                </p>
                {event.sourceUrl && (
                  <a
                    href={event.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex min-h-9 items-center text-xs font-semibold text-muted-2 underline hover:text-foreground"
                  >
                    Source: {siteName(event.sourceUrl)} ↗
                  </a>
                )}
              </div>
            </>
          ) : (
            <>
              <h3 className="text-base font-bold text-foreground">Host</h3>
              <div className="mt-3 flex items-center gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-rival-red to-rival-red-dim text-sm font-extrabold text-white">
                  {event.hostName
                    .split(" ")
                    .map((w) => w[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-foreground">{event.hostName}</p>
                  {event.hostBusinessId && <p className="text-[11px] text-muted-2">Kairos partner</p>}
                </div>
                {event.hostBusinessId && (
                  <Link
                    href={`/partners/${event.hostBusinessId}`}
                    className="shrink-0 rounded-full border border-border-subtle px-3 py-2 text-xs font-bold text-foreground-secondary hover:border-border-strong"
                    data-testid="event-host-profile"
                  >
                    View profile
                  </Link>
                )}
              </div>
            </>
          )}

          <div className="mt-3 flex gap-3">
            {!official && (
              <button
                onClick={() => setShowReport(true)}
                className="min-h-11 flex-1 rounded-full border border-border-subtle bg-background text-xs font-bold text-foreground-secondary transition hover:bg-surface-raised"
              >
                Report event
              </button>
            )}
            <button
              onClick={handleNotInterested}
              className="min-h-11 flex-1 rounded-full border border-border-subtle bg-background text-xs font-bold text-foreground-secondary transition hover:bg-surface-raised"
            >
              Not interested
            </button>
          </div>

          {reported && <p className="mt-2 text-center text-xs font-semibold text-emerald-400">Report submitted — thanks.</p>}

          {isAdmin && official && (
            <div className="mt-6 rounded-2xl border border-border-subtle bg-surface p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-muted-2">Admin</p>
              <button
                type="button"
                onClick={() => router.push("/admin/events")}
                className="mt-3 min-h-11 w-full rounded-full border border-border-subtle text-xs font-bold text-foreground-secondary"
              >
                Review in Admin › Events
              </button>
            </div>
          )}

          {!official && (isAdmin || isPoster) && (
            <div className="mt-6 rounded-2xl border border-border-subtle bg-surface p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-muted-2">{isAdmin ? "Admin" : "Your event"}</p>
              {isAdmin && event.source === "db" && (
                <label className="mt-3 flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={event.sponsored}
                    disabled={busy}
                    onChange={(e) => {
                      const next = e.target.checked;
                      adminAction(() => setSponsored(event.id, next)).then((r) => {
                        if (r?.status === "ok" && fetched?.event) setFetched({ id, event: r.event });
                      });
                    }}
                    className="h-4 w-4 accent-rival-red"
                  />
                  <span className="text-sm text-foreground">
                    Sponsored <span className="text-muted-2">(paid promotion)</span>
                  </span>
                </label>
              )}
              <div className="mt-3 flex gap-2">
                {isAdmin && event.status !== "removed" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm("Remove this event from Explore for everyone?")) return;
                      const r = await adminAction(() => removeEvent(event.id));
                      if (r?.status === "ok") router.push("/explore");
                    }}
                    className="min-h-11 flex-1 rounded-full border border-rival-red/50 text-xs font-bold text-rival-red disabled:opacity-50"
                  >
                    Remove event
                  </button>
                )}
                {isPoster && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm("Delete your event? This can't be undone.")) return;
                      const r = await adminAction(() => deleteEvent(event.id));
                      if (r?.status === "ok") router.push("/explore");
                    }}
                    className="min-h-11 flex-1 rounded-full border border-border-subtle text-xs font-bold text-foreground-secondary disabled:opacity-50"
                  >
                    Delete event
                  </button>
                )}
              </div>
              {adminError && <p className="mt-2 text-xs text-rival-red">{adminError}</p>}
            </div>
          )}
        </section>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-md border-t border-border-subtle bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <a
          href={event.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-rival-red text-sm font-extrabold tracking-wide text-white hover:bg-red-600"
        >
          {(event.linkLabel || "Register").toUpperCase()} <span aria-hidden>↗</span>
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </div>

      {showReport && (
        <ReportModal
          targetLabel={event.title}
          onClose={() => setShowReport(false)}
          onSubmit={(reason, note) => {
            reportEvent(event.id, user?.email);
            submitReport({
              kind: "event",
              itemId: event.id,
              itemLabel: event.title,
              reason,
              details: note || null,
              reporterEmail: user?.email || null,
            });
            setShowReport(false);
            setReported(true);
          }}
        />
      )}
    </div>
  );
}
