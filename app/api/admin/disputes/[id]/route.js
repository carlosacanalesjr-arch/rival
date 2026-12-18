import { getVerifiedUser } from "@/app/lib/server/auth";
import { adminDecide, DisputeError } from "@/app/lib/server/disputeStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { isDisputeAdminEmail } from "@/app/lib/trainerAccess";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// The admin's final decision: { outcome: "upheld" | "rejected" }. Overrides the judges' vote.
export async function POST(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!isDisputeAdminEmail(caller?.email)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const { outcome } = (await request.json().catch(() => null)) || {};
  return lockedResponse(async () => {
    try {
      await adminDecide((await params).id, outcome, caller.email);
      return Response.json({ ok: true });
    } catch (err) {
      if (err instanceof DisputeError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
