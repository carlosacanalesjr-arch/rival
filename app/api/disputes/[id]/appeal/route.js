import { getVerifiedUser } from "@/app/lib/server/auth";
import { DisputeError, fileAppeal } from "@/app/lib/server/disputeStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// Appeal the judges' decision: { reason }. The requester or the accused, within the appeal window.
// Goes to the admin queue (/admin/disputes).
export async function POST(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { reason } = (await request.json().catch(() => null)) || {};
  return lockedResponse(async () => {
    try {
      await fileAppeal((await params).id, caller.userId, reason);
      return Response.json({ ok: true });
    } catch (err) {
      if (err instanceof DisputeError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
