import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { getAllParticipants, getChallenge, getParticipant, saveParticipant } from "@/app/lib/server/challengeStore";
import { isChallengeEnded } from "@/app/lib/challengeDates";
import { withUserLock, lockedResponse } from "@/app/lib/server/locks";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { divisionFor, readProfileDivision } from "@/app/lib/server/divisionStore";
import { challengeYear } from "@/app/lib/leaderboardDivisions";

export const dynamic = "force-dynamic";

// After the member saves their gender / birth year in Settings: updates the division (display
// only; app/lib/leaderboardDivisions.js) on every challenge they're in that hasn't ended, so the
// Men / Women and age-group views match their profile straight away.
export async function POST(request) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const profile = await readProfileDivision(getUserSupabase(request), caller.userId);
  const mine = (await getAllParticipants()).filter((p) => p.userId === caller.userId);
  return lockedResponse(() =>
    withUserLock(caller.userId, async () => {
      let updated = 0;
      for (const { challengeId } of mine) {
        const challenge = getChallenge(challengeId);
        if (!challenge || isChallengeEnded(challenge)) continue;
        const p = await getParticipant(challengeId, caller.userId);
        if (!p) continue;
        const division = divisionFor(profile, challengeYear(challenge));
        if (JSON.stringify(division) === JSON.stringify(p.division ?? null)) continue;
        await saveParticipant({ ...p, division });
        updated += 1;
      }
      return Response.json({ updated });
    })
  );
}
