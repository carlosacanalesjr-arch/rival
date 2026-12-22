import { getVerifiedUser } from "@/app/lib/server/auth";
import { getChallenge } from "@/app/lib/server/challengeStore";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { fileLiftDispute, LiftError } from "@/app/lib/server/liftStore";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { DISPUTE_STAKE_POINTS } from "@/app/lib/challengeDisputes";

export const dynamic = "force-dynamic";

// Dispute someone's PR video: { challengeId, userId, logId, reason }. An admin decides it; if the
// video stands, the member who disputed it loses DISPUTE_STAKE_POINTS, like every dispute.
export async function POST(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const body = (await request.json().catch(() => null)) || {};
  const challenge = getChallenge(body.challengeId || "");
  if (!challenge || !canOpenChallenge(challenge, caller.isAdmin)) return Response.json({ error: "Lift not found." }, { status: 404 });
  try {
    const d = await fileLiftDispute(caller, { challengeId: challenge.id, userId: String(body.userId || ""), logId: String(body.logId || ""), reason: body.reason });
    return Response.json({ ok: true, id: d.id, stake: DISPUTE_STAKE_POINTS }, { status: 201 });
  } catch (err) {
    if (err instanceof LiftError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
