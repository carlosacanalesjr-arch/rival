import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { suggestEvent } from "@/app/lib/server/businessStore";
import { businessAnswer, readJson } from "@/app/lib/server/businessRoute";

export const dynamic = "force-dynamic";

// Explore > "Suggest an event": POST { name, date (YYYY-MM-DD), location, link? }. Goes only to
// the admin's list (Admin > Partners > Suggestions); never shown to members.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();
  const body = await readJson(request);
  return businessAnswer(caller, async () => {
    await suggestEvent(caller.userId, body);
    return { ok: true };
  }, { write: true });
}
