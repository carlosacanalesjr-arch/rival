import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getChallenge } from "@/app/lib/server/challengeStore";
import { approveResult, getReviewQueue, rejectResult, signVideoUrls, StrengthError } from "@/app/lib/server/strengthStore";
import { isCompetitiveStrength } from "@/app/lib/strengthChallenges";
import { lockedResponse } from "@/app/lib/server/locks";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// Admin only. The review queue for competitive Strength challenges: each one's current top 3 real
// results, with a signed link to each video. Placement points are paid only for approved results.
export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const items = await getReviewQueue();
  const videos = await signVideoUrls(getUserSupabase(request), items.map((i) => i.videoPath));
  return Response.json(items.map(({ videoPath, ...i }) => ({ ...i, videoUrl: (videoPath && videos.get(videoPath)) || null })));
}

// body: { challengeId, userId, decision: "approve" | "reject" }
//   approve  the result can earn its placement bonus (paid now if the challenge has ended)
//   reject   marked invalid: every point from the challenge removed, plus the 1-point penalty
export async function POST(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { challengeId, userId, decision } = (await request.json().catch(() => null)) || {};
  if (decision !== "approve" && decision !== "reject") return Response.json({ error: "Invalid decision" }, { status: 400 });
  const challenge = getChallenge(challengeId);
  if (!challenge || !isCompetitiveStrength(challenge)) return Response.json({ error: "Challenge not found" }, { status: 404 });
  if (typeof userId !== "string" || !userId) return Response.json({ error: "Result not found" }, { status: 404 });

  return lockedResponse(async () => {
    try {
      const result =
        decision === "approve"
          ? await approveResult(challenge, userId, { reviewedBy: caller.email })
          : await rejectResult(challenge, userId, { reviewedBy: caller.email });
      return Response.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof StrengthError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
