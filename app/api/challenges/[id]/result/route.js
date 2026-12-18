import { getRedis, RESULT_PHOTOS_KEY } from "@/app/lib/kv";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import {
  getChallenge,
  getParticipant,
  saveParticipant,
  addPoints,
  participantKey,
  publicParticipation,
  getPointsTotal,
  SUBMIT_POINTS,
  syncFinishPoints,
  usesFinishRule,
  earnsNoPoints,
} from "@/app/lib/server/challengeStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { isCompetitiveStrength, isTrainingChallenge, MAX_VIDEO_SECONDS, VIDEO_BUCKET } from "@/app/lib/strengthChallenges";
import { checkUploadedVideo, isOwnVideoPath } from "@/app/lib/server/strengthStore";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";

export const dynamic = "force-dynamic";

// Raster formats only — SVG can carry script, and this data is later served back as an image.
const PHOTO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
// The client downsizes photos before upload (ChallengeDetail.js); this caps what reaches Redis.
const MAX_PHOTO_CHARS = 1_400_000;
const VERIFICATIONS = new Set(["confirmed", "needs_review"]);

// Submit (or resubmit) a result: a photo, or a video for competitive Strength. One result per
// member per challenge; resubmitting (until it ends) replaces it and its photo/video.
// Points: under the finish rule, submitting is finishing, so the pending points are paid now
// (once). Older records: the first submission earns +1, resubmitting never earns again.
export async function POST(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in to submit results" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });
  if (!canOpenChallenge(challenge, caller.isAdmin)) {
    return Response.json({ error: `${challenge.category} challenges are coming soon.` }, { status: 403 });
  }
  // Running goals add up logged runs instead (app/api/challenges/[id]/runs).
  if (challenge.kind === "running-goal") return Response.json({ error: "Log a run instead." }, { status: 400 });
  // Strength training challenges are logged instead (app/api/challenges/[id]/logs).
  if (isTrainingChallenge(challenge)) return Response.json({ error: "Log your progress instead." }, { status: 400 });

  if (challenge.paused) return Response.json({ error: "This challenge is paused. Try again later." }, { status: 409 });

  const body = (await request.json().catch(() => null)) || {};
  const score = Number(body.score);
  if (!Number.isFinite(score) || score < 0) return Response.json({ error: "Enter a valid result" }, { status: 400 });
  // Custom challenges (Admin > Challenges): time trials are seconds (fastest wins), the rest are in
  // the challenge's unit, whole numbers except miles.
  if (challenge.custom) {
    const max = challenge.maxScore || 100_000;
    if (score <= 0 || score > max) return Response.json({ error: "Enter a valid result" }, { status: 400 });
    if (!challenge.lowerIsBetter && !challenge.scoreDecimals && !Number.isInteger(score)) {
      return Response.json({ error: "Enter a whole number" }, { status: 400 });
    }
  }

  // Strength competitive challenges: a video the member already uploaded to their own folder in the
  // challenge-videos bucket, instead of a photo. Every result waits for an admin's review.
  const videoMode = isCompetitiveStrength(challenge);
  let video = null;
  const maxVideoSeconds = challenge.videoMaxSeconds || MAX_VIDEO_SECONDS;
  // No proof needed (custom challenges that ask for none).
  const noProof = challenge.custom && challenge.proofType === "none";
  if (videoMode) {
    if (!challenge.custom && (!Number.isInteger(score) || score > 500)) {
      return Response.json({ error: "Enter your push-up count" }, { status: 400 });
    }
    if (!isOwnVideoPath(body.videoPath, caller.userId, challenge.id)) {
      return Response.json({ error: "Attach your video" }, { status: 400 });
    }
    const seconds = Number(body.videoSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > maxVideoSeconds + 1) {
      return Response.json({ error: `Videos can be up to ${maxVideoSeconds} seconds long.` }, { status: 400 });
    }
    const problem = await checkUploadedVideo(getUserSupabase(request), body.videoPath);
    if (problem) return Response.json({ error: problem.error }, { status: problem.status });
    video = { videoPath: body.videoPath, videoSeconds: Math.round(seconds * 10) / 10 };
  } else if (!noProof) {
    if (typeof body.photoUrl !== "string" || !PHOTO_PATTERN.test(body.photoUrl)) {
      return Response.json({ error: "Attach a PNG, JPEG, WebP, or GIF photo" }, { status: 400 });
    }
    if (body.photoUrl.length > MAX_PHOTO_CHARS) {
      return Response.json({ error: "Photo is too large. Try a smaller image." }, { status: 413 });
    }
  }
  const verification = videoMode
    ? "needs_review"
    : noProof
      ? "none"
      : VERIFICATIONS.has(body.verification)
        ? body.verification
        : "needs_review";
  const detectedValue = !videoMode && Number.isFinite(Number(body.detectedValue)) ? Number(body.detectedValue) : null;

  // Under the user's lock: the "first submission?" check and the award must not interleave with
  // a second submit (double point) or an admin invalidation (would undo the disqualification).
  return lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      const p = await getParticipant(challenge.id, caller.userId);
      if (!p) return Response.json({ error: "Join this challenge first" }, { status: 409 });
      if (p.disqualified)
        return Response.json({ error: "Your result for this challenge was removed after review." }, { status: 409 });
      if (!isChallengeOpen(challenge)) return Response.json({ error: "This challenge has ended." }, { status: 409 });

      if (!videoMode && !noProof) {
        await getRedis().hset(RESULT_PHOTOS_KEY, { [participantKey(challenge.id, caller.userId)]: body.photoUrl });
      }
      const previousVideo = video && p.videoPath && p.videoPath !== video.videoPath ? p.videoPath : null;

      const finishRule = usesFinishRule(p);
      const firstSubmission = !finishRule && !earnsNoPoints(p) && !p.points?.submit;
      const updated = {
        ...p,
        score,
        verification,
        detectedValue,
        ...(noProof ? { noProof: true } : {}),
        submittedAt: new Date().toISOString(),
        points: finishRule ? p.points : { ...p.points, submit: firstSubmission ? SUBMIT_POINTS : p.points.submit },
        // A new video needs a new review.
        ...(video ? { ...video, reviewStatus: null, reviewedBy: null, reviewedAt: null } : {}),
      };
      await saveParticipant(updated);
      if (previousVideo) {
        getUserSupabase(request).storage.from(VIDEO_BUCKET).remove([previousVideo]).catch(() => {});
      }

      if (finishRule) {
        const finish = await syncFinishPoints(challenge, updated);
        return Response.json({
          participation: publicParticipation(finish.participant),
          points: finish.total ?? (await getPointsTotal(caller.userId)),
          earned: Math.max(0, finish.delta),
          finished: finish.delta > 0,
        });
      }

      const total = firstSubmission
        ? (await addPoints(caller.userId, SUBMIT_POINTS, { reason: "submitted_result", challenge })).total
        : await getPointsTotal(caller.userId);

      return Response.json({
        participation: publicParticipation(updated),
        points: total,
        earned: firstSubmission ? SUBMIT_POINTS : 0,
      });
    }),
  );
}
