import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { avatarUrl } from "@/app/lib/avatar";
import {
  getChallenge,
  getAllParticipants,
  getRemovedSeedKeys,
  buildLeaderboard,
  finalizeEndedChallenges,
  isFinalized,
  placementsPayableAt,
  PLACEMENT_BONUS,
} from "@/app/lib/server/challengeStore";
import { isChallengeEnded } from "@/app/lib/challengeDates";
import { signVideoUrls } from "@/app/lib/server/strengthStore";
import { processDisputes } from "@/app/lib/server/disputeStore";
import { isTrainingChallenge } from "@/app/lib/strengthChallenges";
import { loadChallengeDefinitions } from "@/app/lib/server/customChallengeStore";
import { DIVISION_AWARDS } from "@/app/lib/leaderboardDivisions";

export const dynamic = "force-dynamic";

// Profile photo URLs by user id, read as the caller so blocks apply (challenge_profiles in
// supabase/migrations/20261215000000_profile_photos.sql). Best effort: on any failure the board
// still loads, with initials.
async function avatarsByUser(request, userIds) {
  if (userIds.length === 0) return new Map();
  try {
    const { data, error } = await getUserSupabase(request).rpc("challenge_profiles", { ids: userIds });
    // Not created until the profile photos SQL is run: initials for everyone, nothing to log.
    if (error?.code === "PGRST202" || error?.code === "42883") return new Map();
    if (error) throw error;
    return new Map((data || []).map((row) => [row.id, avatarUrl(row.avatar_path)]));
  } catch (err) {
    console.error("Couldn't load leaderboard profile photos", err);
    return new Map();
  }
}

// Full ranked leaderboard — only for members who have joined this challenge.
export async function GET(request, { params }) {
  await loadChallengeDefinitions();
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });

  const challenge = getChallenge((await params).id);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });
  // Strength training challenges are personal: no leaderboard.
  if (isTrainingChallenge(challenge)) return Response.json({ error: "This challenge has no leaderboard." }, { status: 404 });

  await processDisputes();
  await finalizeEndedChallenges();
  const [participants, removed, finalized] = await Promise.all([
    getAllParticipants(),
    getRemovedSeedKeys(),
    isFinalized(challenge.id),
  ]);
  const joined = participants.some((p) => p.challengeId === challenge.id && p.userId === caller.userId);
  if (!joined) return Response.json({ error: "Join this challenge to see the leaderboard." }, { status: 403 });

  const board = buildLeaderboard(challenge, participants, removed);
  const ended = isChallengeEnded(challenge);
  const [avatars, videos] = await Promise.all([
    avatarsByUser(request, board.filter((e) => e.userId).map((e) => e.userId)),
    // Strength competitive: signed links to the result videos, made as the caller.
    signVideoUrls(getUserSupabase(request), board.map((e) => e.proof?.videoPath)),
  ]);
  const entries = board.map(
    ({ userId, submittedAt: _s, bonusEligible = true, ...e }) => ({
      ...e,
      proof: e.proof?.videoPath || e.proof?.videoExpired
        ? {
            ...(e.proof.videoExpired ? { videoExpired: true } : {}),
            verification: e.proof.verification,
            reviewStatus: e.proof.reviewStatus,
            videoUrl: videos.get(e.proof.videoPath) || null,
            ...(e.proof.photoUrl ? { photoUrl: e.proof.photoUrl } : {}),
          }
        : e.proof,
      avatarUrl: (userId && avatars.get(userId)) || null,
      isSelf: userId === caller.userId,
      bonus: finalized && bonusEligible ? PLACEMENT_BONUS[e.awardRank] || 0 : 0,
      // Ended but not final yet (dispute window, or a dispute/appeal still open): what it would pay.
      pendingBonus: !finalized && ended && bonusEligible ? PLACEMENT_BONUS[e.awardRank] || 0 : 0,
    })
  );
  // Every entry carries its division and age group for the Men / Women and age-group views (display
  // only, never a birth year). `rank` is overall; bonuses go by `awardRank` (overall unless
  // DIVISION_AWARDS is on, app/lib/leaderboardDivisions.js).
  return Response.json({ finalized, divisionAwards: DIVISION_AWARDS, entries, payableAt: ended && !finalized ? placementsPayableAt(challenge) : null });
}
