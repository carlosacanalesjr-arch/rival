import { getRedis, CHALLENGE_FLAGS_KEY, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import { getVerifiedUser, getUserSupabase } from "@/app/lib/server/auth";
import { signVideoUrls } from "@/app/lib/server/strengthStore";
import { withLock, lockedResponse } from "@/app/lib/server/locks";
import { FLAG_REASONS, resultKey } from "@/app/lib/challengeFlagReasons";
import { getChallenge, getParticipant, userIdFromEntryId, photoPath, runPhotoPath } from "@/app/lib/server/challengeStore";

export const dynamic = "force-dynamic";

const MAX_NOTE_LENGTH = 500;

// GET has three scopes:
//   ?scope=removed — public: keys of results an admin marked invalid, so every leaderboard can
//                    drop them. Only keys are returned, never the records.
//   ?scope=mine    — keys of results the signed-in caller has already flagged, so the UI can
//                    show "Flagged" instead of the button after a reload.
//   (default)      — admin only: every open flagged result with all of its flags.
// The caller is identified from their verified Supabase token (app/lib/server/auth.js).
export async function GET(request) {
  const scope = new URL(request.url).searchParams.get("scope");
  const caller = await getVerifiedUser(request);
  const email = caller?.email ?? null;
  const redis = getRedis();

  if (scope === "removed") {
    const keys = (await redis.hkeys(INVALID_RESULTS_KEY)) || [];
    return Response.json(keys);
  }

  if (scope === "mine") {
    if (!email) return Response.json([]);
    const all = (await redis.hgetall(CHALLENGE_FLAGS_KEY)) || {};
    const mine = Object.values(all)
      .filter((r) => r.reporters?.includes(email))
      .map((r) => r.key);
    return Response.json(mine);
  }

  if (!caller?.isAdmin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const all = (await redis.hgetall(CHALLENGE_FLAGS_KEY)) || {};
  // Records whose flags were cleared as "valid" stay stored (for `reporters`), but aren't queued.
  const open = Object.values(all).filter((r) => r.flags?.length > 0);
  // Strength competitive results are videos: signed links for the admin to watch.
  const videos = await signVideoUrls(getUserSupabase(request), open.map((r) => r.videoPath));
  return Response.json(open.map((r) => (r.videoPath ? { ...r, videoUrl: videos.get(r.videoPath) || null } : r)));
}

// Record shape: { key, challengeId, challengeTitle, unit, entryId, userId (real members only),
// athleteName, athleteInitials, score, photoUrl, flags: [{ reporterEmail, reason, note, createdAt }], reporters: [email], createdAt }
//
// Any signed-in member can flag a result, once per result. The result's details (athlete,
// score, proof photo) are snapshotted from the server's own data — never from the request — so
// the admin sees exactly what was on the leaderboard when it was flagged.
//
// Adding a flag is a read-modify-write of the result's record, so it runs under that result's
// flag lock — two members flagging the same result at the same instant both land.
export async function POST(request) {
  const caller = await getVerifiedUser(request);
  if (!caller?.email) return Response.json({ error: "Sign in to flag results" }, { status: 401 });

  const body = (await request.json().catch(() => null)) || {};
  const { challengeId, entryId, reason, note = null } = body;
  if (!challengeId || !entryId) return Response.json({ error: "Missing result" }, { status: 400 });
  if (!FLAG_REASONS.includes(reason)) return Response.json({ error: "Invalid reason" }, { status: 400 });

  const challenge = getChallenge(challengeId);
  if (!challenge) return Response.json({ error: "Challenge not found" }, { status: 404 });

  // Resolve the flagged result: a real member's (`u_<userId>`) or a seeded athlete's.
  const targetUserId = userIdFromEntryId(entryId);
  let snapshot;
  if (targetUserId) {
    if (targetUserId === caller.userId) {
      return Response.json({ error: "You can't flag your own result" }, { status: 400 });
    }
    const p = await getParticipant(challengeId, targetUserId);
    if (!p || p.score == null || p.disqualified) return Response.json({ error: "Result not found" }, { status: 404 });
    snapshot = {
      userId: targetUserId,
      athleteName: p.name,
      athleteInitials: p.initials,
      score: p.score,
      photoUrl: p.videoPath ? null : photoPath(challengeId, targetUserId),
      // Strength competitive: the result's video (the admin page gets a signed link to it).
      videoPath: p.videoPath || null,
      // Running goals: every logged run, so the admin can check each photo.
      runs: Array.isArray(p.runs)
        ? p.runs.map((r) => ({ miles: r.miles, at: r.at, photoUrl: runPhotoPath(challengeId, targetUserId, r.id) }))
        : null,
    };
  } else {
    const seed = challenge.leaderboard.find((e) => e.id === entryId && !e.isSelf);
    if (!seed) return Response.json({ error: "Result not found" }, { status: 404 });
    snapshot = {
      userId: null,
      athleteName: seed.name,
      athleteInitials: seed.initials,
      score: seed.score,
      photoUrl: null,
    };
  }

  const reporterEmail = caller.email;
  const key = resultKey(challengeId, entryId);
  return lockedResponse(() =>
    withLock(`flag:${key}`, () =>
      addFlag(key, { challenge, challengeId, entryId, snapshot, reporterEmail, reason, note }),
    ),
  );
}

async function addFlag(key, { challenge, challengeId, entryId, snapshot, reporterEmail, reason, note }) {
  const redis = getRedis();
  const existing = await redis.hget(CHALLENGE_FLAGS_KEY, key);

  // `reporters` is everyone who has *ever* flagged this result — it survives an admin clearing
  // the flags as valid, so the same member can't re-flag a result that was already reviewed.
  if (existing?.reporters?.includes(reporterEmail)) {
    return Response.json({ error: "Already flagged" }, { status: 409 });
  }

  const flag = {
    reporterEmail,
    reason,
    note: typeof note === "string" && note.trim() ? note.trim().slice(0, MAX_NOTE_LENGTH) : null,
    createdAt: new Date().toISOString(),
  };

  // Re-snapshot on every flag so a resubmitted result shows its current score/photo.
  const record = {
    ...(existing || { key, challengeId, entryId, createdAt: flag.createdAt }),
    challengeTitle: challenge.title,
    unit: challenge.unit,
    ...snapshot,
    flags: [...(existing?.flags || []), flag],
    reporters: [...(existing?.reporters || []), reporterEmail],
  };

  await redis.hset(CHALLENGE_FLAGS_KEY, { [key]: record });
  return Response.json({ key, flagCount: record.flags.length }, { status: 201 });
}
