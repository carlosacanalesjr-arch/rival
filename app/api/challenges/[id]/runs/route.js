import { getVerifiedUser } from "@/app/lib/server/auth";
import { getChallenge, publicParticipation } from "@/app/lib/server/challengeStore";
import { deleteRun, logRun, RunError } from "@/app/lib/server/runningGoalStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { formatRunDay, isValidRunDate, MAX_MILES_PER_RUN } from "@/app/lib/runningGoals";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { canOpenChallenge } from "@/app/lib/challengeCategories";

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
    return { response: Response.json({ error: "Running challenges are coming soon." }, { status: 403 }) };
  }
  if (!isChallengeOpen(challenge)) {
    const error = Date.now() < challenge.startsAt ? `This challenge starts ${challenge.startLabel}.` : "This challenge has ended.";
    return { response: Response.json({ error }, { status: 409 }) };
  }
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

// Log a run toward a running goal: { miles, date, photoUrl, verification, detectedValue }.
// `date` (YYYY-MM-DD) is the day the run happened: any day of the challenge window up to today,
// including days before the member joined. The first run earns the +1 submission point.
export async function POST(request, { params }) {
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;

  const body = (await request.json().catch(() => null)) || {};
  const miles = Number(body.miles);
  if (!Number.isFinite(miles) || miles <= 0 || miles > MAX_MILES_PER_RUN) {
    return Response.json({ error: `Enter the miles for this run (up to ${MAX_MILES_PER_RUN}).` }, { status: 400 });
  }
  if (!isValidRunDate(challenge, body.date)) {
    return Response.json(
      { error: `Pick the day you ran, between ${formatRunDay(challenge.startDay)} and today.` },
      { status: 400 }
    );
  }
  if (typeof body.photoUrl !== "string" || !PHOTO_PATTERN.test(body.photoUrl)) {
    return Response.json({ error: "Attach a PNG, JPEG, WebP, or GIF photo" }, { status: 400 });
  }
  if (body.photoUrl.length > MAX_PHOTO_CHARS) {
    return Response.json({ error: "Photo is too large. Try a smaller image." }, { status: 413 });
  }
  const verification = VERIFICATIONS.has(body.verification) ? body.verification : "needs_review";
  const detectedValue = Number.isFinite(Number(body.detectedValue)) ? Number(body.detectedValue) : null;

  return handled(() =>
    withUserLock(caller.userId, async () => {
      const result = await logRun(challenge, caller.userId, { miles, date: body.date, photoUrl: body.photoUrl, verification, detectedValue });
      return Response.json(
        {
          participation: publicParticipation(result.participant),
          points: result.total,
          earned: result.earned,
          goalReached: result.newlyReached,
        },
        { status: 201 }
      );
    })
  );
}

// Delete one of your runs: ?run=<id>.
export async function DELETE(request, { params }) {
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;
  const runId = new URL(request.url).searchParams.get("run") || "";
  if (!/^[0-9a-f]{8}$/.test(runId)) return Response.json({ error: "Run not found." }, { status: 404 });

  return handled(() =>
    withUserLock(caller.userId, async () => {
      const result = await deleteRun(challenge, caller.userId, runId);
      return Response.json({ participation: publicParticipation(result.participant), points: result.total });
    })
  );
}
