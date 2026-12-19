import { getVerifiedUser } from "@/app/lib/server/auth";
import { getChallenge, getParticipant } from "@/app/lib/server/challengeStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { issueProofCode } from "@/app/lib/server/hyroxStore";

export const dynamic = "force-dynamic";

// The one-time code a member shows (or says) in their video, for challenges that ask for one (HYROX
// machine tests, app/lib/hyroxTests.js). Asked for when they tap "Submit result"; valid for
// PROOF_CODE_MINUTES, and the result route checks it and stores it with the result.
// Body: { fresh: true } for a new code even if the current one hasn't expired.
export async function POST(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge || !challenge.proofCode) return Response.json({ error: "Challenge not found" }, { status: 404 });
  if (!canOpenChallenge(challenge, caller.isAdmin)) {
    return Response.json({ error: `${challenge.category} challenges are coming soon.` }, { status: 403 });
  }
  if (challenge.paused) return Response.json({ error: "This challenge is paused. Try again later." }, { status: 409 });
  if (!isChallengeOpen(challenge)) return Response.json({ error: "This challenge isn't open." }, { status: 409 });

  const p = await getParticipant(challenge.id, caller.userId);
  if (!p) return Response.json({ error: "Join this challenge first" }, { status: 409 });
  if (p.disqualified) return Response.json({ error: "Your result for this challenge was removed after review." }, { status: 409 });

  const body = (await request.json().catch(() => null)) || {};
  const record = await issueProofCode(challenge.id, caller.userId, { fresh: body.fresh === true });
  return Response.json({ code: record.code, issuedAt: record.issuedAt, expiresAt: record.expiresAt });
}
