import { getVerifiedUser } from "@/app/lib/server/auth";
import { getAllParticipants, getChallenge, getParticipant, publicParticipation, saveParticipant } from "@/app/lib/server/challengeStore";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { isHundredDays, progressFor, versionFor } from "@/app/lib/hundredDays";

export const dynamic = "force-dynamic";

// The "100 Days" community wall (app/lib/hundredDays.js): members who finished and chose to be on
// it. Opt-in only: nobody is listed unless they turned it on.
const WALL_LIMIT = 200;

export async function GET(request, { params }) {
  const challenge = getChallenge((await params).id);
  if (!challenge || !isHundredDays(challenge)) return Response.json({ error: "Challenge not found" }, { status: 404 });
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in to see the wall" }, { status: 401 });
  const finishers = (await getAllParticipants())
    .filter((p) => p.challengeId === challenge.id && p.wallOptIn && !p.disqualified)
    .map((p) => ({ p, progress: progressFor(p) }))
    .filter(({ p, progress }) => p.completedAt || progress?.completed)
    .map(({ p, progress }) => ({
      name: p.name,
      initials: p.initials,
      version: versionFor(p, p.version)?.label || "Standard",
      finishedOn: progress?.completedOn || p.completedAt?.slice(0, 10) || null,
      isSelf: p.userId === caller.userId,
    }))
    .sort((a, b) => (b.finishedOn || "").localeCompare(a.finishedOn || ""))
    .slice(0, WALL_LIMIT);
  return Response.json({ finishers });
}

// { optIn: true | false }: show (or stop showing) yourself on the wall once you've finished.
export async function POST(request, { params }) {
  const challenge = getChallenge((await params).id);
  if (!challenge || !isHundredDays(challenge)) return Response.json({ error: "Challenge not found" }, { status: 404 });
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const body = (await request.json().catch(() => null)) || {};
  if (typeof body.optIn !== "boolean") return Response.json({ error: "Say whether to show you on the wall." }, { status: 400 });
  return lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      const p = await getParticipant(challenge.id, caller.userId);
      if (!p) return Response.json({ error: "Join this challenge first" }, { status: 404 });
      const updated = { ...p, wallOptIn: body.optIn };
      await saveParticipant(updated);
      return Response.json({ participation: publicParticipation(updated) });
    })
  );
}
