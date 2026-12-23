import { randomUUID } from "node:crypto";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getChallenge, getParticipant, publicParticipation } from "@/app/lib/server/challengeStore";
import { addTrainingLog, checkUploadedVideo, deleteTrainingLog, isOwnVideoPath, StrengthError } from "@/app/lib/server/strengthStore";
import { deleteRunFromRunningGoals, logRunToRunningGoals } from "@/app/lib/server/runningGoalStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { formatRunDay, isValidRunDate } from "@/app/lib/runningGoals";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { formatLogValue, isTrainingChallenge, logUnitWord, MAX_LOG_VALUE, VIDEO_BUCKET } from "@/app/lib/strengthChallenges";
import { recordActivity, removeActivity } from "@/app/lib/server/socialStore";
import {
  BACKFILL_DAYS,
  addDays,
  centralToday,
  cleanLogValue,
  countsTowardRunningGoals,
  dailyChallengeConfig,
  formatAmount,
  isHundredDays,
  logDecimals,
  maxSetFor,
} from "@/app/lib/hundredDays";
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
import { addLiftLog, deleteLiftLog, LiftError, settleLiftMonths } from "@/app/lib/server/liftStore";
import { formatKg, isLiftLog, LIMITS as LIFT_LIMITS, monthOf, PR_POINTS, REVIEW_PR_VIDEOS, roundKg, toKg, VIDEO_MAX_SECONDS } from "@/app/lib/liftLog";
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
      if (err instanceof StrengthError || err instanceof LiftError) return Response.json({ error: err.message }, { status: err.status });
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
  if (isLiftLog(challenge)) return logLift(request, caller, challenge, body);
  // Custom training challenges log an amount in their unit (decimals only for miles).
  const raw = Number(body.value);
  const value = challenge.logDecimals ? Math.round(raw * 100) / 100 : raw;
  const max = challenge.maxLogValue || MAX_LOG_VALUE[challenge.log === "time" ? "time" : "reps"];
  // A beep-test level is stored as level * 100 + shuttle (904 = level 9, shuttle 4).
  const badLevel = challenge.log === "level" && (value < 100 || value % 100 > 16);
  if (!Number.isFinite(value) || (!challenge.logDecimals && !Number.isInteger(value)) || value <= 0 || value > max || badLevel) {
    return Response.json(
      { error: challenge.log === "time" ? "Enter your time." : challenge.log === "level" ? "Enter the level and shuttle you reached (e.g. 9.4)." : `Enter how many ${logUnitWord(challenge)}.` },
      { status: 400 }
    );
  }
  if (!isValidRunDate(challenge, body.date)) {
    return Response.json({ error: `Pick a day between ${formatRunDay(challenge.startDay)} and today.` }, { status: 400 });
  }
  // Personal tests (app/lib/testCatalog.js, challengeRules.js): a typed result, a photo optional
  // (no code or screenshot rules: nothing is ranked).
  const optionalPhoto = Boolean(challenge.photoOptional);
  const noProof = (challenge.custom && challenge.proofType === "none") || (optionalPhoto && !body.photoUrl);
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
  const checked = readProof(challenge, body, { photo: !noProof && !optionalPhoto, activityDay: body.date });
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
      const { updated, newlyCompleted, newMilestones } = await addTrainingLog(challenge, caller.userId, {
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
      // The Friends feed (socialStore.js).
      await recordActivity(caller.userId, { kind: "run", title: `Logged ${formatLogValue(challenge, value)}`, detail: challenge.title, ref: `log:${logId}` });
      if (newlyCompleted) await recordActivity(caller.userId, { kind: "challenge", title: `Finished ${challenge.title}`, ref: `finished:${challenge.id}` });
      // Personal hold tests: a badge at each milestone (1, 2, 3 and 5 minutes).
      for (const m of newMilestones || []) {
        await recordActivity(caller.userId, { kind: "badge", title: `Earned the ${formatLogValue(challenge, m)} badge`, detail: challenge.title, ref: `badge:${challenge.id}:${m}` });
      }
      return Response.json({ participation: publicParticipation(updated), completed: newlyCompleted, milestones: newMilestones || [] }, { status: 201 });
    })
  );
  // Same file or near-identical picture as another submission: into the admin flags queue.
  if (duplicates.length && saved.ok) await flagDuplicates(challenge, caller.userId, duplicates, { where: `Log on ${formatRunDay(body.date)}` });
  return saved;
}

// The 100-day daily challenges (app/lib/hundredDays.js): reps (or miles) for today or yesterday
// (Central), never before the member's own start day. Personal and badge-only: no video or code.
// The mile a day takes an optional photo, and each log is also a run on every running mileage
// challenge the member has joined (log once); the response lists every record it changed.
async function logHundredDays(request, caller, challenge, body) {
  const value = cleanLogValue(challenge, body.value);
  if (value == null) {
    const max = maxSetFor(challenge);
    return Response.json(
      { error: logDecimals(challenge) ? `Enter the ${challenge.logUnit} (up to ${max}).` : `Enter how many ${logUnitWord(challenge)} (1–${max}).` },
      { status: 400 }
    );
  }
  const today = centralToday();
  const date = typeof body.date === "string" ? body.date : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < addDays(today, -BACKFILL_DAYS)) {
    return Response.json({ error: "Log for today or yesterday." }, { status: 400 });
  }
  let photoUrl = null;
  if (body.photoUrl != null && body.photoUrl !== "") {
    if (dailyChallengeConfig(challenge)?.photo !== "optional") return Response.json({ error: "No photo needed for this one." }, { status: 400 });
    if (typeof body.photoUrl !== "string" || !PHOTO_PATTERN.test(body.photoUrl)) {
      return Response.json({ error: "Attach a PNG, JPEG, WebP, or GIF photo" }, { status: 400 });
    }
    if (body.photoUrl.length > MAX_PHOTO_CHARS) return Response.json({ error: "Photo is too large. Try a smaller image." }, { status: 413 });
    photoUrl = body.photoUrl;
  }
  const id = randomUUID().slice(0, 8);
  return handled(() =>
    withUserLock(caller.userId, async () => {
      const { updated, newlyCompleted, newMilestones } = await addTrainingLog(challenge, caller.userId, {
        id,
        value,
        date,
        photoUrl,
        proof: photoUrl ? { hasPhoto: true } : {},
      });
      const participations = { [challenge.id]: publicParticipation(updated) };
      let points;
      let countedToward = [];
      if (countsTowardRunningGoals(challenge)) {
        const goals = await logRunToRunningGoals(
          caller.userId,
          { id, miles: value, date, photoUrl, verification: "needs_review", detectedValue: null, proof: { loggedFrom: challenge.id } },
          { isAdmin: caller.isAdmin }
        );
        for (const r of goals.results) participations[r.challenge.id] = publicParticipation(r.participant);
        countedToward = goals.results.map((r) => ({ id: r.challenge.id, title: r.challenge.title, goalReached: r.newlyReached }));
        points = goals.total;
        await recordActivity(caller.userId, {
          kind: "run",
          title: `Logged ${formatAmount(challenge, value)}`,
          detail: [challenge.title, ...countedToward.map((c) => c.title)].join(" · "),
          ref: `run:${id}`,
        });
      }
      // The Friends feed (socialStore.js): each badge, and the finish.
      for (const m of newMilestones) {
        await recordActivity(caller.userId, { kind: "badge", title: `Earned the Day ${m} badge`, detail: challenge.title, ref: `badge:${challenge.id}:${m}` });
      }
      if (newlyCompleted) {
        await recordActivity(caller.userId, { kind: "badge", title: `Finished all 100 days`, detail: challenge.title, ref: `badge:${challenge.id}:100` });
      }
      return Response.json(
        {
          participation: participations[challenge.id],
          participations,
          countedToward,
          ...(points != null ? { points } : {}),
          completed: newlyCompleted,
          milestones: newMilestones,
        },
        { status: 201 }
      );
    })
  );
}

// Olympic Weightlifting (app/lib/liftLog.js): { weight, unit ("kg" | "lb"), date, bodyweight?,
// bodyweightUnit?, videoPath?, videoSeconds?, proofCode?, media? }. Stored in kg. A video needs the
// one-time code and is a lift from today or yesterday (Central). The first log of a lift + rep max
// is the baseline; a PR beats the best by MIN_PR_KG. A PR with a video makes the month's PR points
// pending (review on) or pays them (review off), once per calendar month.
async function logLift(request, caller, challenge, body) {
  const unit = body.unit === "lb" ? "lb" : "kg";
  const weight = Number(body.weight);
  const value = roundKg(toKg(weight, unit));
  if (!Number.isFinite(value) || value < LIFT_LIMITS.minKg || value > LIFT_LIMITS.maxKg) {
    return Response.json({ error: "Enter the weight you lifted." }, { status: 400 });
  }
  let bodyweightKg = null;
  if (body.bodyweight != null && body.bodyweight !== "") {
    bodyweightKg = roundKg(toKg(Number(body.bodyweight), body.bodyweightUnit === "lb" ? "lb" : "kg"));
    if (!Number.isFinite(bodyweightKg) || bodyweightKg < LIFT_LIMITS.minBodyweightKg || bodyweightKg > LIFT_LIMITS.maxBodyweightKg) {
      return Response.json({ error: "Check your bodyweight, or leave it empty." }, { status: 400 });
    }
  }
  const today = centralToday();
  const date = typeof body.date === "string" ? body.date : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < addDays(today, -LIFT_LIMITS.backfillDays)) {
    return Response.json({ error: "Pick the day you lifted (today or earlier)." }, { status: 400 });
  }
  let video = null;
  if (body.videoPath != null && body.videoPath !== "") {
    if (date < addDays(today, -1)) return Response.json({ error: "A PR video is for a lift from today or yesterday." }, { status: 400 });
    if (!isOwnVideoPath(body.videoPath, caller.userId, challenge.id)) return Response.json({ error: "Attach your video again." }, { status: 400 });
    const seconds = Number(body.videoSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > VIDEO_MAX_SECONDS + 1) {
      return Response.json({ error: `Videos can be up to ${VIDEO_MAX_SECONDS} seconds long.` }, { status: 400 });
    }
    const problem = await checkUploadedVideo(getUserSupabase(request), body.videoPath);
    if (problem) return Response.json({ error: problem.error }, { status: problem.status });
    video = { path: body.videoPath, seconds: Math.round(seconds * 10) / 10 };
  }
  // A video needs the one-time code, shown or said at the end of it.
  const checked = readProof(challenge, body, { video: Boolean(video), photo: false });
  if (checked.error) return Response.json({ error: checked.error }, { status: checked.status });
  const logId = randomUUID().slice(0, 8);
  const selfKey = logMediaKey(caller.userId, logId);
  const fingerprints = mediaFingerprints(body, null);
  let duplicates = [];
  // A refused log deletes its upload, but never a video an earlier log already uses (a resent
  // request with the same path).
  let videoInUse = false;

  const saved = await handled(() =>
    withUserLock(caller.userId, async () => {
      if (video) {
        const current = await getParticipant(challenge.id, caller.userId);
        if ((current?.logs || []).some((l) => l.lift?.video?.path === video.path)) {
          videoInUse = true;
          return Response.json({ error: "That video is already saved with another log. Record a new one." }, { status: 409 });
        }
      }
      const proof = await verifyProofCode(challenge, caller.userId, checked.proof, body.proofCode);
      if (proof.error) return Response.json({ error: proof.error, codeExpired: proof.codeExpired }, { status: proof.status });
      if (video) {
        duplicates = await describeDuplicates(await findDuplicates(selfKey, fingerprints)).catch((err) => {
          console.error("Couldn't check for duplicate media", err);
          return [];
        });
      }
      const mediaKeys = fingerprints.exact.map(([kind, hash]) => `${kind}:${hash}`);
      const month = monthOf(date);
      const { updated, entry } = await addLiftLog(challenge, caller.userId, {
        id: logId,
        value,
        date,
        entered: { weight, unit },
        bodyweightKg,
        video,
        proof: { ...proof.fields, ...(mediaKeys.length ? { mediaKeys } : {}), ...(duplicates.length ? { duplicateMedia: duplicates } : {}) },
      });
      if (proof.fields.proofCode) await consumeProofCode(challenge.id, caller.userId);
      if (video) {
        await rememberMedia(selfKey, { challengeId: challenge.id, userId: caller.userId, item: "log", itemId: logId, day: date }, fingerprints).catch((err) =>
          console.error("Couldn't record media fingerprints", err)
        );
      }
      const after = await settleLiftMonths(caller.userId);
      // The month's PR points: paid now, pending (waiting for review), or already earned.
      const prPoints = !(entry.pr && video)
        ? null
        : after.paid.includes(month)
          ? { status: "earned", points: PR_POINTS }
          : after.awards[month]
            ? { status: "already", points: 0 }
            : { status: "pending", points: PR_POINTS };
      // The Friends feed (socialStore.js): PRs. A PR with a video can be watched and disputed there.
      if (entry.pr) {
        await recordActivity(caller.userId, {
          kind: "pr",
          title: `New PR: ${formatKg(value)}`,
          detail: challenge.title,
          ref: video ? `liftpr:${challenge.id}:${logId}` : `liftlog:${challenge.id}:${logId}`,
        });
      }
      return Response.json(
        {
          participation: publicParticipation(updated),
          entry: { id: entry.id, baseline: entry.baseline, pr: entry.pr, previousBest: entry.previousBest },
          prPoints,
          reviewed: REVIEW_PR_VIDEOS,
          newBadges: after.newBadges,
        },
        { status: 201 }
      );
    })
  );
  if (!saved.ok && video && !videoInUse) getUserSupabase(request).storage.from(VIDEO_BUCKET).remove([video.path]).catch(() => {});
  if (duplicates.length && saved.ok) await flagDuplicates(challenge, caller.userId, duplicates, { where: `PR video on ${formatRunDay(date)}` });
  return saved;
}

// Delete one of your logs: ?log=<id>.
export async function DELETE(request, { params }) {
  await loadChallengeDefinitions();
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;
  const logId = new URL(request.url).searchParams.get("log") || "";
  if (!/^[0-9a-f]{8}$/.test(logId)) return Response.json({ error: "Log not found." }, { status: 404 });

  if (isLiftLog(challenge)) {
    return handled(() =>
      withUserLock(caller.userId, async () => {
        const { updated, log } = await deleteLiftLog(challenge, caller.userId, logId);
        await forgetMedia(logMediaKey(caller.userId, logId), log?.mediaKeys || []).catch(() => {});
        if (log?.lift?.video?.path && !log.lift.video.expiredAt) {
          getUserSupabase(request).storage.from(VIDEO_BUCKET).remove([log.lift.video.path]).catch(() => {});
        }
        await removeActivity(caller.userId, `liftpr:${challenge.id}:${logId}`);
        await removeActivity(caller.userId, `liftlog:${challenge.id}:${logId}`);
        // A deleted PR video can take the month's points back with it.
        const settled = await settleLiftMonths(caller.userId);
        return Response.json({ participation: publicParticipation(updated), takenBack: settled.takenBack });
      })
    );
  }
  return handled(() =>
    withUserLock(caller.userId, async () => {
      const { updated, log } = await deleteTrainingLog(challenge, caller.userId, logId);
      // A deleted log's photo no longer counts as used before.
      await forgetMedia(logMediaKey(caller.userId, logId), log?.mediaKeys || []).catch(() => {});
      await removeActivity(caller.userId, `log:${logId}`);
      const participations = { [challenge.id]: publicParticipation(updated) };
      // The mile a day: the same run comes off the running mileage challenges too.
      if (countsTowardRunningGoals(challenge)) {
        for (const p of await deleteRunFromRunningGoals(caller.userId, logId, { isAdmin: caller.isAdmin })) participations[p.challengeId] = publicParticipation(p);
        await removeActivity(caller.userId, `run:${logId}`);
      }
      return Response.json({ participation: participations[challenge.id], participations });
    })
  );
}
