import { randomUUID } from "node:crypto";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getChallenge, publicParticipation } from "@/app/lib/server/challengeStore";
import { addTrainingLog, deleteTrainingLog, StrengthError } from "@/app/lib/server/strengthStore";
import { deleteRunFromRunningGoals, logRunToRunningGoals } from "@/app/lib/server/runningGoalStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { formatRunDay, isValidRunDate } from "@/app/lib/runningGoals";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { formatLogValue, isTrainingChallenge, logUnitWord, MAX_LOG_VALUE } from "@/app/lib/strengthChallenges";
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
