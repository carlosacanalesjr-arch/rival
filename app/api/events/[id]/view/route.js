import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { recordView } from "@/app/lib/server/businessStore";
import { isShareableId } from "@/app/lib/eventShare";

export const dynamic = "force-dynamic";

// A member opened an Explore event: one view per member per event per day (hosts see the totals).
export async function POST(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const { id } = await params;
  if (!isShareableId(id)) return Response.json({ ok: false }, { status: 404 });
  return Response.json({ ok: await recordView(id, "app", caller.userId) });
}
