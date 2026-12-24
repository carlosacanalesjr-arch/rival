import { getVerifiedUser } from "@/app/lib/server/auth";
import { getRedis } from "@/app/lib/kv";
import { notify } from "@/app/lib/server/challengeStore";
import { publicEvent, recordShare } from "@/app/lib/server/eventShareStore";
import { allowedRecipients, postEventToFeed, senderName, shareRecipients, SocialError, SocialUnavailable } from "@/app/lib/server/socialStore";
import { EVENT_SHARES_MIGRATION, SHARE_METHODS } from "@/app/lib/eventShare";
import { SOCIAL_MIGRATION } from "@/app/lib/social";

export const dynamic = "force-dynamic";

// Sharing an Explore event (app/lib/eventShare.js). Members only.
//   GET   the people the member can send it to (everyone they follow, minus blocks)
//   POST  { method } records a share made outside the app (native sheet, copy, email, story);
//         { method: "friend", toIds } sends it (a notification each);
//         { method: "feed", note } posts it to the member's friends feed.
// Every share is counted by method for the admin's analytics (event_shares).

const unavailable = (err) => {
  console.error("Sharing needs the friends tables", err?.message);
  return Response.json({ error: `Sharing with friends needs ${SOCIAL_MIGRATION} and supabase/migrations/${EVENT_SHARES_MIGRATION} in Supabase first.` }, { status: 503 });
};

export async function GET(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { id } = await params;
  if (!(await publicEvent(id))) return Response.json({ error: "That event can't be shared." }, { status: 404 });
  try {
    return Response.json({ recipients: await shareRecipients(caller.userId) });
  } catch (err) {
    if (err instanceof SocialUnavailable) return Response.json({ recipients: [], available: false });
    throw err;
  }
}

export async function POST(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) || {};
  if (!SHARE_METHODS.includes(body.method)) return Response.json({ error: "Unknown share method." }, { status: 400 });
  const event = await publicEvent(id);
  if (!event) return Response.json({ error: "That event can't be shared." }, { status: 404 });

  try {
    if (body.method === "friend") {
      const to = await allowedRecipients(caller.userId, body.toIds);
      const name = await senderName(caller.userId);
      let sent = 0;
      for (const recipient of to) {
        // One notification per friend per event per day, however often it's sent.
        const first = await getRedis().set(`rival:event-sent:${caller.userId}:${recipient}:${id}`, 1, { nx: true, ex: 24 * 3600 });
        if (!first) continue;
        await notify(recipient, {
          title: `${name} sent you an event`,
          body: [event.title, event.when].filter(Boolean).join(" · "),
          action: { type: "open_event", eventId: id },
        });
        await recordShare(id, "friend", caller.userId);
        sent += 1;
      }
      return Response.json({ ok: true, sent, skipped: to.length - sent });
    }
    if (body.method === "feed") {
      const { privacy } = await postEventToFeed(caller.userId, event, body.note);
      await recordShare(id, "feed", caller.userId);
      return Response.json({ ok: true, privacy });
    }
    const { recorded } = await recordShare(id, body.method, caller.userId);
    return Response.json({ ok: true, recorded });
  } catch (err) {
    if (err instanceof SocialUnavailable) return unavailable(err);
    if (err instanceof SocialError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
