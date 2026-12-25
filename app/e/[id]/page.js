import { cookies, headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicEvent } from "@/app/lib/server/eventShareStore";
import { verifyAccessToken } from "@/app/lib/server/auth";
import { SESSION_COOKIE } from "@/app/lib/publicPaths";
import { eventAppPath, eventPreviewPath } from "@/app/lib/eventShare";
import { recordView } from "@/app/lib/server/businessStore";
import { createHash } from "node:crypto";

// Link-preview fetchers (texts, DMs, social apps) and crawlers aren't views.
const BOT = /bot|crawl|spider|facebookexternalhit|whatsapp|slack|discord|telegram|preview|embed|curl|python|headless/i;

// The public preview of a shared event: anyone with the link can open it, signed in or not (the
// rest of Kairos stays members-only). It shows only the event's name, date, location, image, short
// description and official link, read on the server for this one event (eventShareStore.js).
// "Join Kairos" goes to signup (invite code first) and back to the event in the app afterwards.

export const dynamic = "force-dynamic";

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const event = await publicEvent(id);
  // The page then shows "not found" (streamed, so the status stays 200: kept out of search here).
  if (!event) return { title: "Event not found · Kairos", robots: { index: false, follow: false } };
  const base = await origin();
  const description = [event.when, event.location].filter(Boolean).join(" · ") + (event.description ? ` — ${event.description}` : "");
  const image = { url: `${base}/e/${id}/card`, width: 1200, height: 630, alt: event.title };
  return {
    title: `${event.title} · Kairos`,
    description,
    robots: { index: false, follow: false },
    alternates: { canonical: `${base}${eventPreviewPath(id)}` },
    openGraph: { type: "website", siteName: "Kairos", title: event.title, description, url: `${base}${eventPreviewPath(id)}`, images: [image] },
    twitter: { card: "summary_large_image", title: event.title, description, images: [image.url] },
  };
}

function Row({ icon, children }) {
  return (
    <p className="flex items-start gap-2 text-sm text-foreground-secondary">
      <span aria-hidden className="w-5 shrink-0 text-center">
        {icon}
      </span>
      <span>{children}</span>
    </p>
  );
}

export default async function SharedEventPage({ params }) {
  const { id } = await params;
  const event = await publicEvent(id);
  if (!event) notFound();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const signedIn = Boolean(token && (await verifyAccessToken(token)));
  const back = eventAppPath(id);
  // One view per visitor per day for the host's numbers. The visitor key is a one-way hash kept
  // only for the day (in Redis), never stored with the count.
  const h = await headers();
  const ua = h.get("user-agent") || "";
  if (ua && !BOT.test(ua)) {
    const ip = (h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0] || "").trim();
    await recordView(id, "link", createHash("sha256").update(`${ip}|${ua}|${id}`).digest("hex").slice(0, 32));
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col bg-background px-4 pb-12 pt-6" data-testid="shared-event">
      <p className="text-xl font-extrabold tracking-wide text-foreground">
        KAIROS<span className="text-rival-red">.</span>
      </p>
      <article className="mt-5 overflow-hidden rounded-3xl border border-border-subtle bg-surface">
        <div className="flex aspect-[16/9] w-full items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-950 to-red-950">
          {event.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the poster's uploaded image
            <img src={event.imageUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="rounded-full bg-black/50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">{event.official ? "Official event" : "Event"}</span>
          )}
        </div>
        <div className="space-y-3 p-5">
          <h1 className="text-2xl font-extrabold leading-tight text-foreground" data-testid="shared-event-title">
            {event.title}
          </h1>
          {event.when && <Row icon="📅">{event.when}</Row>}
          {event.location && <Row icon="📍">{event.location}</Row>}
          {event.description && <p className="text-sm leading-relaxed text-muted">{event.description}</p>}
          {event.linkUrl && (
            <a href={event.linkUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-rival-red hover:underline" data-testid="shared-event-link">
              {event.linkLabel} <span aria-hidden>↗</span>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </div>
      </article>

      <section className="mt-6 rounded-3xl border border-border-subtle bg-surface p-5 text-center">
        {signedIn ? (
          <>
            <p className="text-sm text-muted">See who&apos;s going and share it with your friends in the app.</p>
            <Link href={back} className="btn btn-primary mt-4 w-full" data-testid="shared-event-open">
              Open in Kairos
            </Link>
          </>
        ) : (
          <>
            <p className="text-base font-bold text-foreground">Train for it with Kairos</p>
            <p className="mt-1 text-sm text-muted">Programs, challenges and events for athletes. Kairos is invite-only: have your invite code ready.</p>
            <Link href={`/signup/athlete?next=${encodeURIComponent(back)}`} className="btn btn-primary mt-4 w-full" data-testid="shared-event-join">
              Join Kairos
            </Link>
            <Link href={`/login?next=${encodeURIComponent(back)}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-foreground-secondary hover:underline">
              Already a member? Log in
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
