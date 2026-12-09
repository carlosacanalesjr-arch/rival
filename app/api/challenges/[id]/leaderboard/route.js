import { getVerifiedUser } from "@/app/lib/server/auth";
import {
  getChallenge,
  getAllParticipants,
  getRemovedSeedKeys,
  buildLeaderboard,
  finalizeEndedChallenges,
  isFinalized,
  PLACEMENT_BONUS,
} from "@/app/lib/server/challengeStore";

export const dynamic = "force-dynamic";

// Full ranked leaderboard — only for members who have joined this challenge.
export async function GET(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });

  await finalizeEndedChallenges();
  const [participants, removed, finalized] = await Promise.all([
    getAllParticipants(),
    getRemovedSeedKeys(),
    isFinalized(challenge.id),
  ]);
  const joined = participants.some((p) => p.challengeId === challenge.id && p.userId === caller.userId);
  if (!joined) return Response.json({ error: "Join this challenge to see the leaderboard." }, { status: 403 });

  const entries = buildLeaderboard(challenge, participants, removed).map(
    ({ userId, submittedAt: _s, bonusEligible = true, ...e }) => ({
      ...e,
      isSelf: userId === caller.userId,
      bonus: finalized && bonusEligible ? PLACEMENT_BONUS[e.rank] || 0 : 0,
    })
  );
  return Response.json({ finalized, entries });
}
