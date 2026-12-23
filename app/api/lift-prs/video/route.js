import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getChallenge } from "@/app/lib/server/challengeStore";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { liftVideoPath } from "@/app/lib/server/liftStore";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { isLiftLog } from "@/app/lib/liftLog";
import { VIDEO_BUCKET } from "@/app/lib/strengthChallenges";

export const dynamic = "force-dynamic";

// A short-lived link to a lift log's video: ?challengeId=&userId=&logId=[&download=1].
// The member's own (to watch or download before it's deleted), or someone's PR video from the
// Friends feed (to watch, and dispute if it breaks the rules).
export async function GET(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const q = new URL(request.url).searchParams;
  const challenge = getChallenge(q.get("challengeId") || "");
  if (!isLiftLog(challenge) || !canOpenChallenge(challenge, caller.isAdmin)) return Response.json({ error: "Video not found." }, { status: 404 });
  const userId = q.get("userId") || caller.userId;
  const path = await liftVideoPath(caller.userId, { challengeId: challenge.id, userId, logId: q.get("logId") || "" });
  if (!path) return Response.json({ error: "Video not found." }, { status: 404 });
  const ext = path.split(".").pop() || "mp4";
  const download = q.get("download") && userId === caller.userId ? { download: `${challenge.title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-")}.${ext}` } : undefined;
  const { data, error } = await getUserSupabase(request).storage.from(VIDEO_BUCKET).createSignedUrl(path, 10 * 60, download);
  if (error || !data?.signedUrl) return Response.json({ error: "Couldn't get the video right now. Try again." }, { status: 502 });
  return Response.json({ url: data.signedUrl });
}
