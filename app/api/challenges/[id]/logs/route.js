import { getVerifiedUser } from "@/app/lib/server/auth";
import { getChallenge, publicParticipation } from "@/app/lib/server/challengeStore";
import { addTrainingLog, deleteTrainingLog, StrengthError } from "@/app/lib/server/strengthStore";
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { formatRunDay, isValidRunDate } from "@/app/lib/runningGoals";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { isTrainingChallenge, MAX_LOG_VALUE } from "@/app/lib/strengthChallenges";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";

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
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;

  const body = (await request.json().catch(() => null)) || {};
  const value = Number(body.value);
  const max = MAX_LOG_VALUE[challenge.log === "time" ? "time" : "reps"];
  if (!Number.isInteger(value) || value <= 0 || value > max) {
    return Response.json({ error: challenge.log === "time" ? "Enter your time." : "Enter how many push-ups." }, { status: 400 });
  }
  if (!isValidRunDate(challenge, body.date)) {
    return Response.json({ error: `Pick a day between ${formatRunDay(challenge.startDay)} and today.` }, { status: 400 });
  }
  if (typeof body.photoUrl !== "string" || !PHOTO_PATTERN.test(body.photoUrl)) {
    return Response.json({ error: "Attach a PNG, JPEG, WebP, or GIF photo" }, { status: 400 });
  }
  if (body.photoUrl.length > MAX_PHOTO_CHARS) {
    return Response.json({ error: "Photo is too large. Try a smaller image." }, { status: 413 });
  }

  return handled(() =>
    withUserLock(caller.userId, async () => {
      const { updated, newlyCompleted } = await addTrainingLog(challenge, caller.userId, {
        value,
        date: body.date,
        photoUrl: body.photoUrl,
      });
      return Response.json({ participation: publicParticipation(updated), completed: newlyCompleted }, { status: 201 });
    })
  );
}

// Delete one of your logs: ?log=<id>.
export async function DELETE(request, { params }) {
  const { response, caller, challenge } = await load(request, params);
  if (response) return response;
  const logId = new URL(request.url).searchParams.get("log") || "";
  if (!/^[0-9a-f]{8}$/.test(logId)) return Response.json({ error: "Log not found." }, { status: 404 });

  return handled(() =>
    withUserLock(caller.userId, async () => {
      const { updated } = await deleteTrainingLog(challenge, caller.userId, logId);
      return Response.json({ participation: publicParticipation(updated) });
    })
  );
}
