import { getVerifiedUser } from "@/app/lib/server/auth";
import { getBalances, notify } from "@/app/lib/server/challengeStore";
import { getNotificationPrefs } from "@/app/lib/server/notificationPrefs";
import { deliverPointsNotices, markCelebrationSeen, readCelebration } from "@/app/lib/server/pointsCelebrations";

export const dynamic = "force-dynamic";

// The points pop-up waiting for the caller (app/lib/server/pointsCelebrations.js), or null.
// Also puts queued awards in the notification bell, if their "Points updates" setting is on.
// Returns { celebration, delivered } (`delivered`: bell entries just added).
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ celebration: null, delivered: 0 });
  try {
    const prefs = await getNotificationPrefs(request, caller.userId);
    const delivered = await deliverPointsNotices(caller.userId, prefs, notify).catch((err) => {
      console.error("Couldn't deliver points notices", err);
      return 0;
    });
    const { spendable } = await getBalances(caller.userId);
    return Response.json({ celebration: await readCelebration(caller.userId, spendable), delivered });
  } catch (err) {
    console.error("Couldn't read the points celebration", err);
    return Response.json({ celebration: null, delivered: 0 });
  }
}

// The pop-up was shown: { ids } from the GET.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const body = (await request.json().catch(() => null)) || {};
  const { spendable } = await getBalances(caller.userId);
  await markCelebrationSeen(caller.userId, body.ids, spendable);
  return Response.json({ ok: true });
}
