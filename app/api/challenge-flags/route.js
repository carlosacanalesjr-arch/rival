import { getRedis, CHALLENGE_FLAGS_KEY, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import { isTrainerEmail } from "@/app/lib/trainerAccess";
import { FLAG_REASONS, resultKey } from "@/app/lib/challengeFlagReasons";

export const dynamic = "force-dynamic";

const MAX_NOTE_LENGTH = 500;

// GET has three scopes:
//   ?scope=removed — public: keys of results an admin marked invalid, so every leaderboard can
//                    drop them. Only keys are returned, never the records.
//   ?scope=mine    — keys of results the caller (x-user-email) has already flagged, so the UI
//                    can show "Flagged" instead of the button after a reload.
//   (default)      — admin only: every open flagged result with all of its flags.
// Same trust model as /api/reports: the caller's email is client-asserted (see trainerAccess.js).
export async function GET(request) {
  const scope = new URL(request.url).searchParams.get("scope");
  const email = request.headers.get("x-user-email")?.trim().toLowerCase() || null;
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

  if (!isTrainerEmail(email)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const all = (await redis.hgetall(CHALLENGE_FLAGS_KEY)) || {};
  // Records whose flags were cleared as "valid" stay stored (for `reporters`), but aren't queued.
  return Response.json(Object.values(all).filter((r) => r.flags?.length > 0));
}

// Record shape: { key, challengeId, challengeTitle, unit, entryId, athleteName, athleteInitials,
// score, photoUrl, flags: [{ reporterEmail, reason, note, createdAt }], reporters: [email], createdAt }
//
// Any signed-in member can flag a result, once per result. The result's details (athlete,
// score, proof photo) are snapshotted onto the record so the admin sees exactly what was flagged.
//
// Known limitation: adding a flag to an existing record is a read-modify-write of that one hash
// field, so two members flagging the *same* result at the same instant could drop one flag.
// Acceptable for this prototype's traffic; a real database would do this as one atomic write.
export async function POST(request) {
  const body = (await request.json().catch(() => null)) || {};
  const {
    challengeId,
    challengeTitle = null,
    unit = null,
    entryId,
    athleteName = null,
    athleteInitials = null,
    score = null,
    photoUrl = null,
    isSelf = false,
    reason,
    note = null,
  } = body;
  const reporterEmail = body.reporterEmail?.trim().toLowerCase() || null;

  if (!reporterEmail) return Response.json({ error: "Sign in to flag results" }, { status: 401 });
  if (!challengeId || !entryId) return Response.json({ error: "Missing result" }, { status: 400 });
  if (!FLAG_REASONS.includes(reason)) return Response.json({ error: "Invalid reason" }, { status: 400 });
  // "self" is the local-only id every athlete's own entry uses (see ChallengesContext.js), so it
  // never identifies one specific person's result.
  if (isSelf || entryId === "self") return Response.json({ error: "You can't flag your own result" }, { status: 400 });

  const key = resultKey(challengeId, entryId);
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

  const record = existing
    ? { ...existing, flags: [...(existing.flags || []), flag], reporters: [...existing.reporters, reporterEmail] }
    : {
        key,
        challengeId,
        challengeTitle,
        unit,
        entryId,
        athleteName,
        athleteInitials,
        score,
        photoUrl,
        flags: [flag],
        reporters: [reporterEmail],
        createdAt: flag.createdAt,
      };

  await redis.hset(CHALLENGE_FLAGS_KEY, { [key]: record });
  return Response.json({ key, flagCount: record.flags.length }, { status: 201 });
}
