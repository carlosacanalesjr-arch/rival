import { getVerifiedUser } from "@/app/lib/server/auth";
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
import { isChallengeOpen } from "@/app/lib/challengeDates";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";

export const dynamic = "force-dynamic";

const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Join: +1 point. Idempotent — joining again while already in returns the existing record.
export async function POST(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in to join challenges" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });

  const body = (await request.json().catch(() => null)) || {};

  // Under the user's lock so a double-tapped Join can't create two records / award two points.
  return lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      const existing = await getParticipant(challenge.id, caller.userId);
      if (existing?.disqualified) {
        return Response.json({ error: "Your result for this challenge was removed after review." }, { status: 409 });
      }
      if (existing) return Response.json({ participation: publicParticipation(existing) });
      if (!isChallengeOpen(challenge)) return Response.json({ error: "This challenge isn't open." }, { status: 409 });

      const participant = {
        challengeId: challenge.id,
        userId: caller.userId,
        email: caller.email,
        name: clean(body.name, 60) || "Athlete",
        initials: clean(body.initials, 3).toUpperCase() || "?",
        joinedAt: new Date().toISOString(),
        score: null,
        points: { join: JOIN_POINTS, submit: 0, placement: 0 },
      };
      await saveParticipant(participant);
      const { total } = await addPoints(caller.userId, JOIN_POINTS, { reason: "joined", challenge });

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
      if (!isChallengeOpen(challenge)) return { error: "This challenge has ended.", status: 409 };
      return removeParticipant(challenge, p);
    });
    if (outcome.error) return Response.json({ error: outcome.error }, { status: outcome.status });
    // After releasing the user lock (lock order: flag → user).
    await clearOpenFlags(challenge.id, caller.userId);
    return Response.json({ left: true, points: outcome.total });
  });
}
