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
import { isCompetitiveStrength, isMaxRepTest, isTrainingChallenge, MAX_VIDEO_SECONDS, VIDEO_BUCKET } from "@/app/lib/strengthChallenges";
import { checkUploadedVideo, isOwnVideoPath } from "@/app/lib/server/strengthStore";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { isHyroxTest, isValidHyroxScore } from "@/app/lib/hyroxTests";
import { isDekaTest, isValidDekaScore } from "@/app/lib/dekaTests";
import { isWallBallTest } from "@/app/lib/hyroxWallBalls";
import { isCatalogTest, isLiftTest, isMonitorTest, isValidCatalogScore, LIFT_LIMITS, roundKg, sinclairScore, toKg } from "@/app/lib/testCatalog";
import { divisionNoun } from "@/app/lib/competitionDivisions";
import {
  consumeProofCode,
  describeDuplicates,
  findDuplicates,
  flagDuplicates,
  mediaFingerprints,
  readProof,
  rememberMedia,
  resultMediaKey,
  verifyProofCode,
} from "@/app/lib/server/proofStore";
import { divisionFor, readProfileDivision } from "@/app/lib/server/divisionStore";
import { recordActivity } from "@/app/lib/server/socialStore";
import { formatChallengeScore } from "@/app/lib/customChallenges";
import { challengeYear } from "@/app/lib/leaderboardDivisions";
import { addPastAttempt, attemptCount, beatsBest, hasBest } from "@/app/lib/challengeAttempts";

export const dynamic = "force-dynamic";

// Raster formats only — SVG can carry script, and this data is later served back as an image.
const PHOTO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
// The client downsizes photos before upload (ChallengeDetail.js); this caps what reaches Redis.
const MAX_PHOTO_CHARS = 1_400_000;
const VERIFICATIONS = new Set(["confirmed", "needs_review"]);

// Submit (or resubmit) a result: a photo, or a video for competitive Strength (HYROX machine tests:
// both; app/lib/hyroxTests.js). Every one carries the anti-cheating checks (app/lib/challengeProof.js):
// { proofKind: "display" | "screenshot", proofCode, activityDate, media: fingerprints }. One result per
// member per challenge; resubmitting (until it ends) replaces it and its photo/video. Competitive
// (video) challenges keep the best of any number of attempts instead (app/lib/challengeAttempts.js).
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
  // Olympic Weightlifting (testCatalog.js): the weight lifted and the bodyweight (kg or lb, stored
  // in kg), and the score is worked out here: the Sinclair total for the member's sex.
  let lift = null;
  if (isLiftTest(challenge)) {
    const liftKg = roundKg(toKg(body.liftWeight, body.liftUnit === "lb" ? "lb" : "kg"));
    const bodyweightKg = roundKg(toKg(body.bodyweight, body.bodyweightUnit === "lb" ? "lb" : "kg"));
    const sex = body.liftSex === "women" ? "women" : body.liftSex === "men" ? "men" : null;
    if (!Number.isFinite(liftKg) || liftKg < LIFT_LIMITS.minKg || liftKg > LIFT_LIMITS.maxKg) {
      return Response.json({ error: "Enter the weight you lifted." }, { status: 400 });
    }
    if (!Number.isFinite(bodyweightKg) || bodyweightKg < LIFT_LIMITS.minBodyweightKg || bodyweightKg > LIFT_LIMITS.maxBodyweightKg) {
      return Response.json({ error: "Enter your bodyweight." }, { status: 400 });
    }
    if (!sex) return Response.json({ error: "Pick the Sinclair table: men or women." }, { status: 400 });
    lift = { liftKg, bodyweightKg, liftSex: sex, liftEntered: { weight: Number(body.liftWeight), unit: body.liftUnit === "lb" ? "lb" : "kg" } };
    body.score = sinclairScore(liftKg, bodyweightKg, sex);
  }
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
  // HYROX machine tests (app/lib/hyroxTests.js): a video AND a photo of the final monitor screen,
  // a 15–30 second video, the one-time code, and a division from the member's profile.
  const hyrox = isHyroxTest(challenge) || isMonitorTest(challenge);
  // Best-of attempts with the top 3 reviewed: every video test, plus the photo time trials (fastest
  // 400m / mile / 5K: a GPS app screenshot or a treadmill photo, testCatalog.js).
  const bestMode = videoMode || Boolean(challenge.photoTimeTrial);
  const photoRequired = !videoMode || Boolean(challenge.photoRequired);
  let video = null;
  const maxVideoSeconds = challenge.videoMaxSeconds || MAX_VIDEO_SECONDS;
  const minVideoSeconds = challenge.videoMinSeconds || 0;
  // No proof needed (custom challenges that ask for none).
  const noProof = challenge.custom && challenge.proofType === "none";
  if (videoMode) {
    if (hyrox) {
      if (isCatalogTest(challenge) ? !isValidCatalogScore(challenge, score) : !isValidHyroxScore(challenge, score)) {
        return Response.json({ error: challenge.lowerIsBetter ? "Enter your time as m:ss.t" : "Enter your meters" }, { status: 400 });
      }
    } else if (isLiftTest(challenge)) {
      if (!isValidCatalogScore(challenge, score)) return Response.json({ error: "Check the weight and bodyweight." }, { status: 400 });
    } else if (isDekaTest(challenge) || isWallBallTest(challenge) || isMaxRepTest(challenge) || challenge.catalogMaxReps) {
      if (!isValidDekaScore(challenge, score)) {
        return Response.json({ error: `Enter your rep count (${challenge.minScore}–${challenge.maxScore}).` }, { status: 400 });
      }
    } else if (!challenge.custom && (!Number.isInteger(score) || score > 500)) {
      return Response.json({ error: "Enter your push-up count" }, { status: 400 });
    }
    if (!isOwnVideoPath(body.videoPath, caller.userId, challenge.id)) {
      return Response.json({ error: "Attach your video" }, { status: 400 });
    }
    const seconds = Number(body.videoSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > maxVideoSeconds + 1) {
      return Response.json({ error: `Videos can be up to ${maxVideoSeconds} seconds long.` }, { status: 400 });
    }
    if (seconds < minVideoSeconds - 0.5) {
      return Response.json({ error: `Videos need to be at least ${minVideoSeconds} seconds long.` }, { status: 400 });
    }
    const problem = await checkUploadedVideo(getUserSupabase(request), body.videoPath);
    if (problem) return Response.json({ error: problem.error }, { status: problem.status });
    video = { videoPath: body.videoPath, videoSeconds: Math.round(seconds * 10) / 10 };
  }
  if (challenge.photoTimeTrial && !isValidCatalogScore(challenge, score)) {
    return Response.json({ error: "Enter your time (m:ss), for the full distance." }, { status: 400 });
  }
  if (photoRequired && !noProof) {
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
  // Anti-cheating (app/lib/challengeProof.js): videos and display photos need the one-time code
  // (checked again under the lock, and used up when the result saves); app screenshots need an
  // activity date inside the challenge. HYROX monitor photos are always display photos.
  const checked = readProof(challenge, body, {
    video: videoMode,
    photo: photoRequired && !noProof,
    forceDisplay: hyrox,
  });
  if (checked.error) return Response.json({ error: checked.error }, { status: checked.status });
  // Leaderboard division (display only): gender and age group from the member's Settings.
  const division = divisionFor(await readProfileDivision(getUserSupabase(request), caller.userId), challengeYear(challenge));
  const selfKey = resultMediaKey(challenge.id, caller.userId);
  const fingerprints = mediaFingerprints(body, photoRequired && !noProof ? body.photoUrl : null);
  const detectedValue = !videoMode && Number.isFinite(Number(body.detectedValue)) ? Number(body.detectedValue) : null;

  // Under the user's lock: the "first submission?" check and the award must not interleave with
  // a second submit (double point) or an admin invalidation (would undo the disqualification).
  let duplicates = [];
  const response = await lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      const p = await getParticipant(challenge.id, caller.userId);
      if (!p) return Response.json({ error: "Join this challenge first" }, { status: 409 });
      if (p.disqualified)
        return Response.json({ error: "Your result for this challenge was removed after review." }, { status: 409 });
      if (!isChallengeOpen(challenge)) return Response.json({ error: "This challenge has ended." }, { status: 409 });
      if (challenge.competitionDivisions && !p.competitionDivision) {
        return Response.json({ error: `Pick your ${divisionNoun(challenge)} first.`, needsDivision: true }, { status: 409 });
      }
      const proof = await verifyProofCode(challenge, caller.userId, checked.proof, body.proofCode);
      if (proof.error) return Response.json({ error: proof.error, codeExpired: proof.codeExpired }, { status: proof.status });
      // The same file, or a near-identical picture, anywhere before: flagged for review below.
      duplicates = await describeDuplicates(await findDuplicates(selfKey, fingerprints)).catch((err) => {
        console.error("Couldn't check for duplicate media", err);
        return [];
      });

      // Competitive (video) challenges take any number of attempts; only the best counts
      // (app/lib/challengeAttempts.js). An attempt that doesn't beat it is recorded, its video is
      // deleted and the best stays as it was.
      const attempts = bestMode ? attemptCount(p) + 1 : null;
      if (bestMode && hasBest(p) && !beatsBest(challenge, score, p.score)) {
        const kept = {
          ...p,
          attempts,
          pastAttempts: addPastAttempt(p, { score, submittedAt: new Date().toISOString(), outcome: "not_best" }),
        };
        await saveParticipant(kept);
        if (proof.fields.proofCode) await consumeProofCode(challenge.id, caller.userId);
        duplicates = [];
        if (video) getUserSupabase(request).storage.from(VIDEO_BUCKET).remove([video.videoPath]).catch(() => {});
        return Response.json({
          participation: publicParticipation(kept),
          points: await getPointsTotal(caller.userId),
          earned: 0,
          improved: false,
          best: p.score,
          attemptScore: score,
        });
      }

      if (photoRequired && !noProof) {
        await getRedis().hset(RESULT_PHOTOS_KEY, { [participantKey(challenge.id, caller.userId)]: body.photoUrl });
      }
      const previousVideo = video && p.videoPath && p.videoPath !== video.videoPath ? p.videoPath : null;
      const improvedOn = bestMode && hasBest(p) ? p.score : null;

      const finishRule = usesFinishRule(p);
      const firstSubmission = !finishRule && !earnsNoPoints(p) && !p.points?.submit;
      const updated = {
        ...p,
        score,
        verification,
        detectedValue,
        ...(noProof ? { noProof: true } : {}),
        ...(videoMode && photoRequired ? { photoProof: true } : {}),
        // A photo time trial's photo is its proof in the top-3 review too.
        ...(challenge.photoTimeTrial ? { photoProof: true } : {}),
        ...(lift || {}),
        // The code, proof kind and screenshot date, replacing the previous submission's.
        proofCode: null,
        proofCodeIssuedAt: null,
        activityDate: null,
        ...proof.fields,
        division,
        duplicateMedia: duplicates.length ? duplicates : null,
        submittedAt: new Date().toISOString(),
        points: finishRule ? p.points : { ...p.points, submit: firstSubmission ? SUBMIT_POINTS : p.points.submit },
        // A new video needs a new review.
        ...(video ? { ...video, reviewStatus: null, reviewedBy: null, reviewedAt: null } : {}),
        // A new best: the old one is kept as a small record (its video is deleted below), and the
        // video-retention notice starts over.
        ...(bestMode
          ? {
              attempts,
              pastAttempts:
                improvedOn != null
                  ? addPastAttempt(p, { score: p.score, submittedAt: p.submittedAt || null, outcome: "replaced", replacedAt: new Date().toISOString() })
                  : p.pastAttempts || [],
              ...(videoMode ? { videoNoticeAt: null, videoDeleteAfter: null, videoExpiredAt: null } : {}),
              // A photo time trial's new best waits for its review again.
              ...(!videoMode ? { reviewStatus: null, reviewedBy: null, reviewedAt: null } : {}),
            }
          : {}),
      };
      await saveParticipant(updated);
      if (proof.fields.proofCode) await consumeProofCode(challenge.id, caller.userId);
      await rememberMedia(selfKey, { challengeId: challenge.id, userId: caller.userId, item: "result" }, fingerprints).catch((err) =>
        console.error("Couldn't record media fingerprints", err)
      );
      if (previousVideo) {
        getUserSupabase(request).storage.from(VIDEO_BUCKET).remove([previousVideo]).catch(() => {});
      }

      // The Friends feed (socialStore.js): a new personal best, or the first result posted.
      const scoreText = formatChallengeScore(challenge, score);
      if (improvedOn != null) {
        await recordActivity(caller.userId, { kind: "pr", title: `New best: ${scoreText}`, detail: challenge.title, ref: `pr:${challenge.id}:${score}` });
      } else if (!hasBest(p)) {
        await recordActivity(caller.userId, { kind: "challenge", title: `Posted ${scoreText}`, detail: challenge.title, ref: `result:${challenge.id}` });
      }

      if (finishRule) {
        const finish = await syncFinishPoints(challenge, updated);
        return Response.json({
          participation: publicParticipation(finish.participant),
          points: finish.total ?? (await getPointsTotal(caller.userId)),
          earned: Math.max(0, finish.delta),
          finished: finish.delta > 0,
          ...(bestMode ? { improved: true, previousBest: improvedOn } : {}),
        });
      }

      const total = firstSubmission
        ? (await addPoints(caller.userId, SUBMIT_POINTS, { reason: "submitted_result", challenge })).total
        : await getPointsTotal(caller.userId);

      return Response.json({
        participation: publicParticipation(updated),
        points: total,
        earned: firstSubmission ? SUBMIT_POINTS : 0,
        ...(bestMode ? { improved: true, previousBest: improvedOn } : {}),
      });
    }),
  );
  // Same file or near-identical picture as another submission: into the admin flags queue (outside
  // the user's lock: flag → user is the lock order). Never rejected automatically.
  if (duplicates.length && response.ok) await flagDuplicates(challenge, caller.userId, duplicates);
  return response;
}
