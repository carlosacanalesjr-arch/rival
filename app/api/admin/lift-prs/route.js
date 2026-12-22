import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { decideLiftVideo, getLiftReviewQueue, LiftError } from "@/app/lib/server/liftStore";
import { signVideoUrls } from "@/app/lib/server/strengthStore";
import { lockedResponse } from "@/app/lib/server/locks";

export const dynamic = "force-dynamic";

// Admin only. Olympic Weightlifting PR videos to look at (app/lib/liftLog.js): PRs waiting for
// review before their month's points are paid, and disputed PR videos.
export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const items = await getLiftReviewQueue();
  const videos = await signVideoUrls(getUserSupabase(request), items.map((i) => i.videoPath));
  return Response.json(items.map(({ videoPath, ...i }) => ({ ...i, videoUrl: (videoPath && videos.get(videoPath)) || null })));
}

// body: { challengeId, userId, logId, decision: "approve" | "reject" }
export async function POST(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller?.isAdmin) return Response.json({ error: "Forbidden" }, { status: 403 });
  const { challengeId, userId, logId, decision } = (await request.json().catch(() => null)) || {};
  if (decision !== "approve" && decision !== "reject") return Response.json({ error: "Invalid decision" }, { status: 400 });
  return lockedResponse(async () => {
    try {
      const result = await decideLiftVideo({
        challengeId: String(challengeId || ""),
        userId: String(userId || ""),
        logId: String(logId || ""),
        decision: decision === "approve" ? "approved" : "rejected",
        reviewedBy: caller.email,
      });
      return Response.json(result);
    } catch (err) {
      if (err instanceof LiftError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });
}
