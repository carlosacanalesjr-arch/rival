import { getVerifiedUser, unauthorized } from "@/app/lib/server/auth";
import { getPointsLeaderboard } from "@/app/lib/server/challengeStore";

export const dynamic = "force-dynamic";

const MAX_LIMIT = 100;

// Global points leaderboard (home widget + Overall Rankings on the Challenges page). Signed-in members only, like challenge
// leaderboards. ?limit= caps how many top rows come back; the caller's own row is always
// returned separately as `me` so it can be pinned when they're outside the top rows.
export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized("Sign in to see the leaderboard");

  const requested = Number(new URL(request.url).searchParams.get("limit"));
  const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, MAX_LIMIT) : 10;

  return Response.json(await getPointsLeaderboard({ limit, callerId: caller.userId }));
}
