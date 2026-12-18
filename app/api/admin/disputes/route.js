import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { adminDisputes } from "@/app/lib/server/disputeStore";
import { signVideoUrls } from "@/app/lib/server/strengthStore";
import { isDisputeAdminEmail } from "@/app/lib/trainerAccess";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// The dispute queue: appeals and disputes with too few judges first, then recent ones. Only the
// dispute admin (trainerAccess.js DISPUTE_ADMIN_EMAILS) can see it.
export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!isDisputeAdminEmail(caller?.email)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const disputes = await adminDisputes();
  const videos = await signVideoUrls(getUserSupabase(request), disputes.map((d) => d.evidence?.videoPath));
  return Response.json({
    disputes: disputes.map((d) =>
      d.evidence?.videoPath ? { ...d, evidence: { ...d.evidence, videoUrl: videos.get(d.evidence.videoPath) || null } } : d
    ),
  });
}
