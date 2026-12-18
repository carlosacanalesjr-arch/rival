import { getVerifiedUser } from "@/app/lib/server/auth";
import { getChallenge } from "@/app/lib/server/challengeStore";
import { challengeDisputeView, DisputeError, fileDispute } from "@/app/lib/server/disputeStore";
import { lockedResponse } from "@/app/lib/server/locks";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// Challenge disputes (app/lib/challengeDisputes.js).
//   GET ?challenge=<id>                         -> the caller's dispute view for that challenge
//   POST { challengeId, accusedEntryId, reason } -> file a dispute (finishers only, in the window)
function load(id) {
  const challenge = getChallenge(id);
  if (!challenge || isTrainingChallenge(challenge)) return null;
  return challenge;
}

export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const challenge = load(new URL(request.url).searchParams.get("challenge"));
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });
  return Response.json(await challengeDisputeView(challenge, caller.userId));
}

export async function POST(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const body = (await request.json().catch(() => null)) || {};
  const challenge = load(body.challengeId);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });
  return lockedResponse(async () => {
    try {
      await fileDispute(challenge, caller, { accusedEntryId: body.accusedEntryId, reason: body.reason });
      return Response.json(await challengeDisputeView(challenge, caller.userId), { status: 201 });
    } catch (err) {
      if (err instanceof DisputeError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
