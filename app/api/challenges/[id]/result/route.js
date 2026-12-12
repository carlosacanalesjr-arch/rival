import { getRedis, RESULT_PHOTOS_KEY } from "@/app/lib/kv";
import { getVerifiedUser } from "@/app/lib/server/auth";
import {
  getChallenge,
  getParticipant,
  saveParticipant,
  addPoints,
  participantKey,
  publicParticipation,
  getPointsTotal,
  SUBMIT_POINTS,
} from "@/app/lib/server/challengeStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { canOpenChallenge } from "@/app/lib/challengeCategories";

export const dynamic = "force-dynamic";

// Raster formats only — SVG can carry script, and this data is later served back as an image.
const PHOTO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
// The client downsizes photos before upload (ChallengeDetail.js); this caps what reaches Redis.
const MAX_PHOTO_CHARS = 1_400_000;
const VERIFICATIONS = new Set(["confirmed", "needs_review"]);

// Submit (or resubmit) a photo-backed result. The first submission earns +1; resubmitting
// replaces the result and photo but never earns again.
export async function POST(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in to submit results" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });
  if (!canOpenChallenge(challenge, caller.isAdmin)) {
    return Response.json({ error: `${challenge.category} challenges are coming soon.` }, { status: 403 });
  }
  // Running goals add up logged runs instead (app/api/challenges/[id]/runs).
  if (challenge.kind === "running-goal") return Response.json({ error: "Log a run instead." }, { status: 400 });

  const body = (await request.json().catch(() => null)) || {};
  const score = Number(body.score);
  if (!Number.isFinite(score) || score < 0) return Response.json({ error: "Enter a valid result" }, { status: 400 });
  if (typeof body.photoUrl !== "string" || !PHOTO_PATTERN.test(body.photoUrl)) {
    return Response.json({ error: "Attach a PNG, JPEG, WebP, or GIF photo" }, { status: 400 });
  }
  if (body.photoUrl.length > MAX_PHOTO_CHARS) {
    return Response.json({ error: "Photo is too large. Try a smaller image." }, { status: 413 });
  }
  const verification = VERIFICATIONS.has(body.verification) ? body.verification : "needs_review";
  const detectedValue = Number.isFinite(Number(body.detectedValue)) ? Number(body.detectedValue) : null;

  // Under the user's lock: the "first submission?" check and the award must not interleave with
  // a second submit (double point) or an admin invalidation (would undo the disqualification).
  return lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      const p = await getParticipant(challenge.id, caller.userId);
      if (!p) return Response.json({ error: "Join this challenge first" }, { status: 409 });
      if (p.disqualified)
        return Response.json({ error: "Your result for this challenge was removed after review." }, { status: 409 });
      if (!isChallengeOpen(challenge)) return Response.json({ error: "This challenge has ended." }, { status: 409 });

      await getRedis().hset(RESULT_PHOTOS_KEY, { [participantKey(challenge.id, caller.userId)]: body.photoUrl });

      const firstSubmission = !p.points?.submit;
      const updated = {
        ...p,
        score,
        verification,
        detectedValue,
        submittedAt: new Date().toISOString(),
        points: { ...p.points, submit: firstSubmission ? SUBMIT_POINTS : p.points.submit },
      };
      await saveParticipant(updated);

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
