import { getRedis, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import { getVerifiedUser } from "@/app/lib/server/auth";
import {
  getAllParticipants,
  publicParticipation,
  getPointsTotal,
  getUnreadCount,
  finalizeEndedChallenges,
} from "@/app/lib/server/challengeStore";

export const dynamic = "force-dynamic";

// One call the app makes on load: real participant counts per challenge, seeded results an
// admin removed, and — for a signed-in caller — their own participations, points, and unread
// notification count. Also the lazy trigger for awarding placement bonuses on ended challenges.
export async function GET(request) {
  await finalizeEndedChallenges();

  const caller = await getVerifiedUser(request);
  const [participants, removed] = await Promise.all([
    getAllParticipants(),
    getRedis().hkeys(INVALID_RESULTS_KEY),
  ]);

  const counts = {};
  for (const p of participants) {
    if (!p.disqualified) counts[p.challengeId] = (counts[p.challengeId] || 0) + 1;
  }

  let me = null;
  if (caller) {
    const participations = {};
    for (const p of participants) {
      if (p.userId === caller.userId) participations[p.challengeId] = publicParticipation(p);
    }
    const [points, unread] = await Promise.all([getPointsTotal(caller.userId), getUnreadCount(caller.userId)]);
    me = { participations, points, unread };
  }

  return Response.json({ counts, removed: removed || [], me });
}
