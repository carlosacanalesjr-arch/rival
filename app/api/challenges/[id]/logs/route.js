import { randomUUID } from "node:crypto";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getChallenge, publicParticipation } from "@/app/lib/server/challengeStore";
import { addTrainingLog, checkUploadedVideo, deleteTrainingLog, isOwnVideoPath, StrengthError } from "@/app/lib/server/strengthStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { formatRunDay, isValidRunDate } from "@/app/lib/runningGoals";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { isTrainingChallenge, logUnitWord, MAX_LOG_VALUE, MAX_VIDEO_SECONDS, VIDEO_BUCKET } from "@/app/lib/strengthChallenges";
import { BACKFILL_DAYS, MAX_SET, addDays, centralToday, isHundredDays } from "@/app/lib/hundredDays";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import {
  consumeProofCode,
  describeDuplicates,
  findDuplicates,
  flagDuplicates,
  forgetMedia,
  logMediaKey,
  mediaFingerprints,
  readProof,
  rememberMedia,
  verifyProofCode,
} from "@/app/lib/server/proofStore";
import { divisionFor, readProfileDivision } from "@/app/lib/server/divisionStore";
import { challengeYear } from "@/app/lib/leaderboardDivisions";

export const dynamic = "force-dynamic";

// Same photo rules as the result route: raster only, downsized by the app first.
const PHOTO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 1_400_000;

async function load(request, params) {
  const caller = await getVerifiedUser(request);
  if (!caller) return { response: Response.json({ error: "Sign in to log progress" }, { status: 401 }) };
  const challenge = getChallenge((await params).id);
  if (!challenge || !isTrainingChallenge(challenge)) {
    return { response: Response.json({ error: "Challenge not found" }, { status: 404 }) };
  }
  if (!canOpenChallenge(challenge, caller.isAdmin)) {
    return { response: Response.json({ error: `${challenge.category} challenges are coming soon.` }, { status: 403 }) };
  }
  if (!isChallengeOpen(challenge)) {
    return { response: Response.json({ error: "This challenge isn't open." }, { status: 409 }) };
  }
  if (challenge.paused) return { response: Response.json({ error: "This challenge is paused. Try again later." }, { status: 409 }) };
  return { caller, challenge };
}

const handled = (fn) =>
  lockedResponse(async () => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof StrengthError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });

// Log progress on a Strength training challenge: { value, date, photoUrl }. `value` is reps, or
// seconds for a timed challenge; `date` (YYYY-MM-DD) is the day it was done, any day of the
// challenge up to today. No points: training challenges are for accountability.
export async function POST(request, { params }) {
  await loadChallengeDefinitions();
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;

  const body = (await request.json().catch(() => null)) || {};
  if (isHundredDays(challenge)) return logHundredDays(request, caller, challenge, body);
  // Custom training challenges log an amount in their unit (decimals only for miles).
  const raw = Number(body.value);
  const value = challenge.logDecimals ? Math.round(raw * 100) / 100 : raw;
  const max = challenge.maxLogValue || MAX_LOG_VALUE[challenge.log === "time" ? "time" : "reps"];
  if (!Number.isFinite(value) || (!challenge.logDecimals && !Number.isInteger(value)) || value <= 0 || value > max) {
    return Response.json(
      { error: challenge.log === "time" ? "Enter your time." : `Enter how many ${logUnitWord(challenge)}.` },
      { status: 400 }
    );
  }
  if (!isValidRunDate(challenge, body.date)) {
    return Response.json({ error: `Pick a day between ${formatRunDay(challenge.startDay)} and today.` }, { status: 400 });
  }
  const noProof = challenge.custom && challenge.proofType === "none";
  if (!noProof) {
    if (typeof body.photoUrl !== "string" || !PHOTO_PATTERN.test(body.photoUrl)) {
      return Response.json({ error: "Attach a PNG, JPEG, WebP, or GIF photo" }, { status: 400 });
    }
    if (body.photoUrl.length > MAX_PHOTO_CHARS) {
      return Response.json({ error: "Photo is too large. Try a smaller image." }, { status: 413 });
    }
  }

  // Anti-cheating (app/lib/challengeProof.js): a display photo needs the one-time code; an app
  // screenshot's activity date is the log's day (already inside the challenge, checked above).
  const checked = readProof(challenge, body, { photo: !noProof, activityDay: body.date });
  if (checked.error) return Response.json({ error: checked.error }, { status: checked.status });
  const logId = randomUUID().slice(0, 8);
  const selfKey = logMediaKey(caller.userId, logId);
  const fingerprints = mediaFingerprints(body, noProof ? null : body.photoUrl);
  const division = divisionFor(await readProfileDivision(getUserSupabase(request), caller.userId), challengeYear(challenge));
  let duplicates = [];

  const saved = await handled(() =>
    withUserLock(caller.userId, async () => {
      const proof = await verifyProofCode(challenge, caller.userId, checked.proof, body.proofCode);
      if (proof.error) return Response.json({ error: proof.error, codeExpired: proof.codeExpired }, { status: proof.status });
      duplicates = await describeDuplicates(await findDuplicates(selfKey, fingerprints)).catch((err) => {
        console.error("Couldn't check for duplicate media", err);
        return [];
      });
      const mediaKeys = fingerprints.exact.map(([kind, hash]) => `${kind}:${hash}`);
      const { updated, newlyCompleted } = await addTrainingLog(challenge, caller.userId, {
        id: logId,
        value,
        date: body.date,
        photoUrl: noProof ? null : body.photoUrl,
        proof: { ...proof.fields, ...(mediaKeys.length ? { mediaKeys } : {}), ...(duplicates.length ? { duplicateMedia: duplicates } : {}) },
        division,
      });
      if (proof.fields.proofCode) await consumeProofCode(challenge.id, caller.userId);
      await rememberMedia(selfKey, { challengeId: challenge.id, userId: caller.userId, item: "log", itemId: logId, day: body.date }, fingerprints).catch(
        (err) => console.error("Couldn't record media fingerprints", err)
      );
      return Response.json({ participation: publicParticipation(updated), completed: newlyCompleted }, { status: 201 });
    })
  );
  // Same file or near-identical picture as another submission: into the admin flags queue.
  if (duplicates.length && saved.ok) await flagDuplicates(challenge, caller.userId, duplicates, { where: `Log on ${formatRunDay(body.date)}` });
  return saved;
}

// The 100-day challenge (app/lib/hundredDays.js): reps for today or yesterday (Central), never
// before the member's own start day, with an optional photo or video. Personal and badge-only, so
// no one-time code: proof is there for the member's own record.
async function logHundredDays(request, caller, challenge, body) {
  const value = Number(body.value);
  if (!Number.isInteger(value) || value <= 0 || value > MAX_SET) {
    return Response.json({ error: `Enter how many push-ups (1–${MAX_SET}).` }, { status: 400 });
  }
  const today = centralToday();
  const date = typeof body.date === "string" ? body.date : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < addDays(today, -BACKFILL_DAYS)) {
    return Response.json({ error: "Log sets for today or yesterday." }, { status: 400 });
  }
  let photoUrl = null;
  if (body.photoUrl != null && body.photoUrl !== "") {
    if (typeof body.photoUrl !== "string" || !PHOTO_PATTERN.test(body.photoUrl)) {
      return Response.json({ error: "Attach a PNG, JPEG, WebP, or GIF photo" }, { status: 400 });
    }
    if (body.photoUrl.length > MAX_PHOTO_CHARS) return Response.json({ error: "Photo is too large. Try a smaller image." }, { status: 413 });
    photoUrl = body.photoUrl;
  }
  let video = null;
  if (body.videoPath) {
    if (!isOwnVideoPath(body.videoPath, caller.userId, challenge.id)) return Response.json({ error: "That video can't be used." }, { status: 400 });
    const seconds = Number(body.videoSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_VIDEO_SECONDS + 1) {
      return Response.json({ error: `Videos can be up to ${MAX_VIDEO_SECONDS} seconds long.` }, { status: 400 });
    }
    const problem = await checkUploadedVideo(getUserSupabase(request), body.videoPath);
    if (problem) return Response.json({ error: problem.error }, { status: problem.status });
    video = { videoPath: body.videoPath, videoSeconds: Math.round(seconds * 10) / 10 };
  }
  if (photoUrl && video) return Response.json({ error: "Attach a photo or a video, not both." }, { status: 400 });
  const removeVideos = (paths) => getUserSupabase(request).storage.from(VIDEO_BUCKET).remove(paths);
  return handled(() =>
    withUserLock(caller.userId, async () => {
      const { updated, newlyCompleted, newMilestones } = await addTrainingLog(
        challenge,
        caller.userId,
        { id: randomUUID().slice(0, 8), value, date, photoUrl, ...(video || {}) },
        { removeVideos }
      );
      return Response.json({ participation: publicParticipation(updated), completed: newlyCompleted, milestones: newMilestones }, { status: 201 });
    })
  );
}

// Delete one of your logs: ?log=<id>.
export async function DELETE(request, { params }) {
  await loadChallengeDefinitions();
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;
  const logId = new URL(request.url).searchParams.get("log") || "";
  if (!/^[0-9a-f]{8}$/.test(logId)) return Response.json({ error: "Log not found." }, { status: 404 });

  return handled(() =>
    withUserLock(caller.userId, async () => {
      const { updated, log } = await deleteTrainingLog(challenge, caller.userId, logId);
      if (log?.videoPath) await getUserSupabase(request).storage.from(VIDEO_BUCKET).remove([log.videoPath]).catch(() => {});
      // A deleted log's photo no longer counts as used before.
      await forgetMedia(logMediaKey(caller.userId, logId), log?.mediaKeys || []).catch(() => {});
      return Response.json({ participation: publicParticipation(updated) });
    })
  );
}
