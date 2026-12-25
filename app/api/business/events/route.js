import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { createHostEvent, deleteHostEvent, hostEvents, updateHostEvent } from "@/app/lib/server/businessStore";
import { businessAnswer, readJson } from "@/app/lib/server/businessRoute";

export const dynamic = "force-dynamic";

// Event Host > My events. Every new or changed event waits for the admin's approval.
//   GET                       { events: [... with stats { views, appViews, linkViews, shares, sharesByMethod }] }
//   POST { ...event }         submit a new event
//   PATCH { id, ...event }    change one (goes back for review)
//   DELETE { id }             withdraw one
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  return businessAnswer(caller, async () => ({ events: await hostEvents(caller.userId) }));
}

export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await readJson(request);
  return businessAnswer(caller, async () => ({ event: await createHostEvent(caller.userId, body) }), { write: true });
}

export async function PATCH(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await readJson(request);
  return businessAnswer(caller, async () => ({ event: await updateHostEvent(caller.userId, body.id, body) }), { write: true });
}

export async function DELETE(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await readJson(request);
  return businessAnswer(caller, async () => {
    await deleteHostEvent(caller.userId, body.id);
    return { ok: true };
  }, { write: true });
}
