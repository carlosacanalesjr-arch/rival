// Server-only. Flagged challenge results (the Admin > Flags queue), shared by members' flags
// (/api/challenge-flags) and automatic flags (a single run over REVIEW_MILES_PER_RUN).
// Imported only from app/api/** route handlers.
//
// Record shape: { key, challengeId, challengeTitle, unit, entryId, userId (real members only),
// athleteName, athleteInitials, score, photoUrl, videoPath, runs,
// flags: [{ reporterEmail, reason, note, createdAt, auto? }], reporters: [email], createdAt }
import { getRedis, CHALLENGE_FLAGS_KEY } from "@/app/lib/kv";
import { resultKey } from "@/app/lib/challengeFlagReasons";
import { getParticipant, realEntryId, photoPath, runPhotoPath } from "@/app/lib/server/challengeStore";
import { withLock } from "@/app/lib/server/locks";

const MAX_NOTE_LENGTH = 500;

// Who an automatic flag shows as on the admin page.
export const AUTO_REPORTER = "Automatic review";

// What the admin sees for a real member's result, from the server's own data (never the request).
export function memberSnapshot(challengeId, userId, p) {
  return {
    userId,
    athleteName: p.name,
    athleteInitials: p.initials,
    score: p.score,
    photoUrl: p.videoPath ? null : photoPath(challengeId, userId),
    // Strength competitive: the result's video (the admin page gets a signed link to it).
    videoPath: p.videoPath || null,
    // Running goals: every logged run, so the admin can check each photo.
    runs: Array.isArray(p.runs)
      ? p.runs.map((r) => ({ miles: r.miles, at: r.at, date: r.date || null, photoUrl: runPhotoPath(challengeId, userId, r.id) }))
      : null,
  };
}

// Adds one flag to a result's record. Call under the result's flag lock (`flag:<key>`).
// Returns { status, flagCount } (409: this reporter already flagged it).
export async function addFlag(key, { challenge, challengeId, entryId, snapshot, reporterEmail, reason, note }) {
  const redis = getRedis();
  const existing = await redis.hget(CHALLENGE_FLAGS_KEY, key);

  // `reporters` is everyone who has *ever* flagged this result — it survives an admin clearing
  // the flags as valid, so the same member can't re-flag a result that was already reviewed.
  if (existing?.reporters?.includes(reporterEmail)) return { status: 409 };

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
  return { status: 201, flagCount: record.flags.length };
}

// Queues a member's result for admin review on its own, e.g. a single run over
// REVIEW_MILES_PER_RUN. Unlike a member's flag it can come back after a review (another long run
// gets checked too); while one is still open, its note is updated instead of adding another.
export async function autoFlagResult(challenge, userId, { reason, note }) {
  const entryId = realEntryId(userId);
  const key = resultKey(challenge.id, entryId);
  // Best effort: the run is already saved, so a busy lock or a Redis hiccup mustn't fail it.
  await withLock(`flag:${key}`, async () => {
    const p = await getParticipant(challenge.id, userId);
    if (!p || p.disqualified) return;
    const redis = getRedis();
    const existing = await redis.hget(CHALLENGE_FLAGS_KEY, key);
    const now = new Date().toISOString();
    const flags = existing?.flags || [];
    const open = flags.findIndex((f) => f.auto);
    const flag = { reporterEmail: AUTO_REPORTER, reason, note: note.slice(0, MAX_NOTE_LENGTH), createdAt: now, auto: true };
    const nextFlags =
      open >= 0
        ? flags.map((f, i) => (i === open ? { ...flag, note: `${f.note}\n${flag.note}`.slice(-MAX_NOTE_LENGTH) } : f))
        : [...flags, flag];
    await redis.hset(CHALLENGE_FLAGS_KEY, {
      [key]: {
        ...(existing || { key, challengeId: challenge.id, entryId, createdAt: now, reporters: [] }),
        challengeTitle: challenge.title,
        unit: challenge.unit,
        ...memberSnapshot(challenge.id, userId, p),
        flags: nextFlags,
      },
    });
  }).catch((err) => console.error("Couldn't queue a result for automatic review", err));
}
