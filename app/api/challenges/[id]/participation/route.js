import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import {
  getChallenge,
  getParticipant,
  saveParticipant,
  addPoints,
  removeParticipant,
  clearOpenFlags,
  publicParticipation,
  JOIN_POINTS,
} from "@/app/lib/server/challengeStore";
import { isChallengeEnded } from "@/app/lib/challengeDates";
import { isRunningGoalJoinClosed, isRunningGoalJoinable } from "@/app/lib/runningGoals";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { canOpenChallenge } from "@/app/lib/challengeCategories";
import { isTrainingChallenge, VIDEO_BUCKET } from "@/app/lib/strengthChallenges";

export const dynamic = "force-dynamic";

const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Join: +1 point (Strength training challenges: no points). Idempotent — joining again while already in returns the existing record.
export async function POST(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in to join challenges" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });
  // Categories that haven't launched (challengeCategories.js): trainer/admin accounts only.
  if (!canOpenChallenge(challenge, caller.isAdmin)) {
    return Response.json({ error: `${challenge.category} challenges are coming soon.` }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) || {};

  // Under the user's lock so a double-tapped Join can't create two records / award two points.
  return lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      const existing = await getParticipant(challenge.id, caller.userId);
      if (existing?.disqualified) {
        return Response.json({ error: "Your result for this challenge was removed after review." }, { status: 409 });
      }
      if (existing) return Response.json({ participation: publicParticipation(existing) });
      if (challenge.kind === "running-goal") {
        // Running goals: joinable until they start (Monday / the 1st, 12:00 AM Central), and
        // from then on the next week's / month's challenge is the one to join.
        if (!isRunningGoalJoinable(challenge)) {
          const closed = isRunningGoalJoinClosed(challenge);
          const next = challenge.period === "weekly" ? "next week's" : "next month's";
          return Response.json(
            { error: closed ? `Joining closed when this challenge started. Join ${next} challenge instead.` : "This challenge isn't open to join yet." },
            { status: 409 },
          );
        }
      } else if (isChallengeEnded(challenge)) {
        // Every other challenge: joinable any time before it ends, including before it starts
        // (results and logs open on the start day).
        return Response.json({ error: "This challenge has ended." }, { status: 409 });
      }

      const joinPoints = isTrainingChallenge(challenge) ? 0 : JOIN_POINTS;
      const participant = {
        challengeId: challenge.id,
        userId: caller.userId,
        email: caller.email,
        name: clean(body.name, 60) || "Athlete",
        initials: clean(body.initials, 3).toUpperCase() || "?",
        joinedAt: new Date().toISOString(),
        score: null,
        points: { join: joinPoints, submit: 0, placement: 0 },
      };
      await saveParticipant(participant);
      const { total } = joinPoints
        ? await addPoints(caller.userId, joinPoints, { reason: "joined", challenge })
        : { total: undefined };

      return Response.json({ participation: publicParticipation(participant), points: total }, { status: 201 });
    }),
  );
}

// Leave: removes the participant, their result + photo, and every point earned from it.
export async function DELETE(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });

  return lockedResponse(async () => {
    const outcome = await withUserLock(caller.userId, async () => {
      const p = await getParticipant(challenge.id, caller.userId);
      if (!p) return { error: "You haven't joined this challenge", status: 404 };
      if (p.disqualified) return { error: "This result was removed after review.", status: 409 };
      // After the end date, placements are final — leaving would silently re-rank everyone.
      // (Before the start is fine: someone signed up for next week's running goal can back out.)
      if (isChallengeEnded(challenge)) return { error: "This challenge has ended.", status: 409 };
      return { ...(await removeParticipant(challenge, p)), videoPath: p.videoPath || null };
    });
    if (outcome.error) return Response.json({ error: outcome.error }, { status: outcome.status });
    // After releasing the user lock (lock order: flag → user).
    await clearOpenFlags(challenge.id, caller.userId);
    // Strength competitive: delete their video too (as the member; best effort).
    if (outcome.videoPath) {
      getUserSupabase(request).storage.from(VIDEO_BUCKET).remove([outcome.videoPath]).catch(() => {});
    }
    return Response.json({ left: true, points: outcome.total });
  });
}
