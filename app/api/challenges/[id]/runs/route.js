import { randomUUID } from "node:crypto";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { flagForReview, getChallenge, publicParticipation } from "@/app/lib/server/challengeStore";
import { deleteRunEverywhere, logRunToJoined, RunError } from "@/app/lib/server/runningGoalStore";
import { mirrorRunToDaily, unmirrorRunFromDaily } from "@/app/lib/server/strengthStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { formatAmount, formatRunDay, goalSport, goalWords, isValidRunDate } from "@/app/lib/runningGoals";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { recordActivity, removeActivity } from "@/app/lib/server/socialStore";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import {
  consumeProofCode,
  describeDuplicates,
  findDuplicates,
  flagDuplicates,
  forgetMedia,
  mediaFingerprints,
  readProof,
  rememberMedia,
  runMediaKey,
  verifyProofCode,
} from "@/app/lib/server/proofStore";
import { divisionFor, readProfileDivision } from "@/app/lib/server/divisionStore";
import { challengeYear } from "@/app/lib/leaderboardDivisions";

export const dynamic = "force-dynamic";

// Same photo rules as the result route: raster only, downsized by the app first.
const PHOTO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 1_400_000;
const VERIFICATIONS = new Set(["confirmed", "needs_review"]);

async function load(request, params) {
  const caller = await getVerifiedUser(request);
  if (!caller) return { response: Response.json({ error: "Sign in to log runs" }, { status: 401 }) };
  const challenge = getChallenge((await params).id);
  if (!challenge || challenge.kind !== "running-goal") {
    return { response: Response.json({ error: "Challenge not found" }, { status: 404 }) };
  }
  if (!canOpenChallenge(challenge, caller.isAdmin)) {
    return { response: Response.json({ error: `${challenge.category} challenges are coming soon.` }, { status: 403 }) };
  }
  if (!isChallengeOpen(challenge)) {
    const error = Date.now() < challenge.startsAt ? `This challenge starts ${challenge.startLabel}.` : "This challenge has ended.";
    return { response: Response.json({ error }, { status: 409 }) };
  }
  if (challenge.paused) return { response: Response.json({ error: "This challenge is paused. Try again later." }, { status: 409 }) };
  return { caller, challenge };
}

const handled = (fn) =>
  lockedResponse(async () => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof RunError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    }
  });

// Log a run (or a Row / SkiErg / Bike session) toward a goal challenge:
// { miles, date, photoUrl, verification, detectedValue }. `miles` is the amount in the challenge's
// unit (miles, meters or calories; runningGoals.js GOAL_SPORTS).
// `date` (YYYY-MM-DD) is the day the run happened: any day of the challenge window up to today,
// including days before the member joined. Any number of runs a day. The run also counts toward
// every other open running goal the member has joined whose window includes that day
// (logRunToJoined); each challenge's first run earns its +1 submission point.
// A single log over the sport's `reviewOver` is saved as "needs review" and goes to the admin
// review queue; over `maxPerLog` it's refused.
export async function POST(request, { params }) {
  await loadChallengeDefinitions();
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;

  const body = (await request.json().catch(() => null)) || {};
  const sport = goalSport(challenge);
  const words = goalWords(challenge.sport);
  const miles = Number(body.miles);
  if (!Number.isFinite(miles) || miles <= 0 || miles > sport.maxPerLog) {
    return Response.json(
      { error: `Enter the ${words.amountWord} for this ${words.noun} (up to ${formatAmount(challenge.sport, sport.maxPerLog)}).` },
      { status: 400 }
    );
  }
  if (!isValidRunDate(challenge, body.date)) {
    return Response.json(
      { error: `Pick the day of the ${words.noun}, between ${formatRunDay(challenge.startDay)} and today.` },
      { status: 400 }
    );
  }
  // Custom challenges can ask for no proof (Admin > Challenges).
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
  // screenshot's activity date is the run's day (already inside the challenge, checked above).
  const checked = readProof(challenge, body, { photo: !noProof, activityDay: body.date });
  if (checked.error) return Response.json({ error: checked.error }, { status: checked.status });
  const runId = randomUUID().slice(0, 8);
  const selfKey = runMediaKey(caller.userId, runId);
  const fingerprints = mediaFingerprints(body, noProof ? null : body.photoUrl);
  const division = divisionFor(await readProfileDivision(getUserSupabase(request), caller.userId), challengeYear(challenge));
  let duplicates = [];
  const needsReview = miles > sport.reviewOver;
  const verification = noProof
    ? "none"
    : needsReview
      ? "needs_review"
      : VERIFICATIONS.has(body.verification)
        ? body.verification
        : "needs_review";
  const detectedValue = Number.isFinite(Number(body.detectedValue)) ? Number(body.detectedValue) : null;

  return handled(async () => {
    const outcome = await withUserLock(caller.userId, async () => {
      const proof = await verifyProofCode(challenge, caller.userId, checked.proof, body.proofCode);
      if (proof.error) return { refused: proof };
      duplicates = await describeDuplicates(await findDuplicates(selfKey, fingerprints)).catch((err) => {
        console.error("Couldn't check for duplicate media", err);
        return [];
      });
      const mediaKeys = fingerprints.exact.map(([kind, hash]) => `${kind}:${hash}`);
      const logged = await logRunToJoined(
        challenge,
        caller.userId,
        {
          id: runId,
          miles,
          date: body.date,
          photoUrl: noProof ? null : body.photoUrl,
          verification,
          detectedValue,
          proof: { ...proof.fields, ...(mediaKeys.length ? { mediaKeys } : {}), ...(duplicates.length ? { duplicateMedia: duplicates } : {}) },
          division,
        },
        { isAdmin: caller.isAdmin }
      );
      if (proof.fields.proofCode) await consumeProofCode(challenge.id, caller.userId);
      await rememberMedia(selfKey, { challengeId: challenge.id, userId: caller.userId, item: "run", itemId: runId, day: body.date }, fingerprints).catch(
        (err) => console.error("Couldn't record media fingerprints", err)
      );
      // Runs also count toward "1 Mile a Day – 100 Days" when the member is in it (log once).
      const daily = challenge.custom || (challenge.sport || "run") !== "run" ? [] : await mirrorRunToDaily(caller.userId, { id: runId, miles, date: body.date });
      return { ...logged, daily };
    });
    if (outcome.refused) {
      return Response.json({ error: outcome.refused.error, codeExpired: outcome.refused.codeExpired }, { status: outcome.refused.status });
    }
    // Same file or near-identical picture as another submission: into the admin flags queue.
    if (duplicates.length) {
      await flagDuplicates(challenge, caller.userId, duplicates, { where: `${words.Noun} on ${formatRunDay(body.date)}` });
    }
    // After releasing the user lock (lock order: flag → user). Best effort: the run is saved
    // either way, and it's already marked "needs review".
    if (needsReview) {
      for (const { challenge: c } of outcome.results) {
        await flagForReview(c, caller.userId, {
          reason: `Single ${words.noun} over ${formatAmount(challenge.sport, sport.reviewOver)}`,
          note: `${formatAmount(challenge.sport, miles)} logged for ${formatRunDay(body.date)}.`,
        }).catch((err) => console.error("Couldn't queue long run for review", err));
      }
    }
    const [primary] = outcome.results;
    // The Friends feed (socialStore.js).
    await recordActivity(caller.userId, {
      kind: "run",
      title: `Logged ${formatAmount(challenge.sport, miles)}`,
      detail: outcome.results.map((r) => r.challenge.title).join(" · "),
      ref: `run:${runId}`,
    });
    return Response.json(
      {
        participation: publicParticipation(primary.participant),
        // Every challenge the run counted toward, this one first.
        participations: Object.fromEntries([
          ...outcome.results.map((r) => [r.challenge.id, publicParticipation(r.participant)]),
          ...outcome.daily.map((p) => [p.challengeId, publicParticipation(p)]),
        ]),
        countedToward: outcome.results.map((r) => ({ id: r.challenge.id, title: r.challenge.title, goalReached: r.newlyReached })),
        points: outcome.total,
        earned: outcome.earned,
        goalReached: primary.newlyReached,
        needsReview,
      },
      { status: 201 }
    );
  });
}

// Delete one of your runs: ?run=<id>. It comes off every challenge it counted toward.
export async function DELETE(request, { params }) {
  await loadChallengeDefinitions();
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;
  const runId = new URL(request.url).searchParams.get("run") || "";
  if (!/^[0-9a-f]{8}$/.test(runId)) return Response.json({ error: "Run not found." }, { status: 404 });

  return handled(() =>
    withUserLock(caller.userId, async () => {
      const { participants: goals, total, run } = await deleteRunEverywhere(challenge, caller.userId, runId, { isAdmin: caller.isAdmin });
      const participants = [...goals, ...(challenge.custom ? [] : await unmirrorRunFromDaily(caller.userId, runId))];
      // A deleted run's photo no longer counts as used before.
      await forgetMedia(runMediaKey(caller.userId, runId), run?.mediaKeys || []).catch(() => {});
      await removeActivity(caller.userId, `run:${runId}`);
      return Response.json({
        participation: publicParticipation(participants[0]),
        participations: Object.fromEntries(participants.map((p) => [p.challengeId, publicParticipation(p)])),
        points: total,
      });
    })
  );
}
