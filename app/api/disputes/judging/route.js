import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { judgingFor } from "@/app/lib/server/disputeStore";
import { signVideoUrls } from "@/app/lib/server/strengthStore";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// The disputes the caller was picked to judge, with the evidence (run photos, or a signed link to
// the video). Never says who filed a dispute.
export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const cases = await judgingFor(caller.userId);
  const videos = await signVideoUrls(getUserSupabase(request), cases.map((c) => c.evidence?.videoPath));
  return Response.json({
    cases: cases.map((c) => ({
      ...c,
      evidence: c.evidence
        ? {
            ...c.evidence,
            userId: undefined,
            videoPath: undefined,
            ...(c.evidence.videoPath ? { videoUrl: videos.get(c.evidence.videoPath) || null } : {}),
          }
        : null,
    })),
  });
}
