import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { addSubscription, cleanSubscription, getSubscriptions, pushConfigured, removeSubscription, sendPush } from "@/app/lib/server/pushStore";

export const dynamic = "force-dynamic";

// This device's push subscription for daily challenge reminders (app/lib/server/pushStore.js).
// Used by Settings (PushNotificationsGuide.js) and the prompt after joining (PushPrompt.js).

// GET ?endpoint=… → { configured, subscribed }: whether push is set up on the server, and whether
// this device's subscription is saved for the member.
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  if (!pushConfigured()) return Response.json({ configured: false, subscribed: false });
  const endpoint = new URL(request.url).searchParams.get("endpoint");
  const list = await getSubscriptions(caller.userId);
  return Response.json({ configured: true, subscribed: Boolean(endpoint && list.some((s) => s.endpoint === endpoint)), devices: list.length });
}

// POST { subscription, test } → saves this device. `test`: also sends a "Notifications are on" push.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  if (!pushConfigured()) return Response.json({ error: "Push notifications aren't set up yet.", configured: false }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const sub = cleanSubscription(body?.subscription);
  if (!sub) return Response.json({ error: "That device couldn't be registered. Please try again." }, { status: 400 });
  await addSubscription(caller.userId, sub);
  if (body?.test) {
    await sendPush(caller.userId, {
      title: "Notifications are on",
      body: "We'll remind you in the afternoon and evening if today's daily challenge goal isn't done.",
      url: "/challenges",
      tag: "push-on",
    });
  }
  return Response.json({ ok: true });
}

// DELETE { endpoint } → removes this device.
export async function DELETE(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await request.json().catch(() => ({}));
  if (typeof body?.endpoint !== "string") return Response.json({ error: "Missing device" }, { status: 400 });
  await removeSubscription(caller.userId, body.endpoint);
  return Response.json({ ok: true });
}
