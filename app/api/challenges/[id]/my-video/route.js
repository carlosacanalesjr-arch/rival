import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getChallenge, getParticipant } from "@/app/lib/server/challengeStore";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { VIDEO_BUCKET } from "@/app/lib/strengthChallenges";

export const dynamic = "force-dynamic";

// "Download my video" (the retention notice, app/lib/videoRetention.js): a short-lived link that
// downloads the caller's own result video for this challenge, while it's still kept.
export async function GET(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { id } = await params;
  const challenge = getChallenge(id);
  const p = challenge ? await getParticipant(id, caller.userId) : null;
  if (!p?.videoPath) return Response.json({ error: "You don't have a video in this challenge." }, { status: 404 });
  if (p.videoExpiredAt) return Response.json({ error: "This video has expired and was deleted.", expired: true }, { status: 410 });
  const ext = p.videoPath.split(".").pop() || "mp4";
  const name = `${challenge.title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "challenge"}.${ext}`;
  const { data, error } = await getUserSupabase(request).storage.from(VIDEO_BUCKET).createSignedUrl(p.videoPath, 10 * 60, { download: name });
  if (error || !data?.signedUrl) return Response.json({ error: "Couldn't get your video right now. Try again." }, { status: 502 });
  return Response.json({ url: data.signedUrl });
}
