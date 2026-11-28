import { getRedis, CHALLENGE_FLAGS_KEY, INVALID_RESULTS_KEY } from "@/app/lib/kv";
import { isTrainerEmail } from "@/app/lib/trainerAccess";

export const dynamic = "force-dynamic";

// Admin review of one flagged result. body: { decision: "valid" | "invalid" }
//   valid   — keep the result; clear its open flags. The record itself stays (with `reporters`)
//             so members who already flagged it can't flag it again.
//   invalid — record the result in INVALID_RESULTS_KEY, which every leaderboard filters out
//             (see ChallengesContext.js), and clear its open flags.
//
// TODO(points): the 1-point penalty, the "marked invalid" notification, and the per-user penalty
// history are intentionally NOT applied here yet — the app has no points system to deduct from.
export async function PATCH(request, { params }) {
  const email = request.headers.get("x-user-email")?.trim().toLowerCase() || null;
  if (!isTrainerEmail(email)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const { decision } = (await request.json().catch(() => null)) || {};
  if (decision !== "valid" && decision !== "invalid") {
    return Response.json({ error: "Invalid decision" }, { status: 400 });
  }

  const key = decodeURIComponent((await params).key);
  const redis = getRedis();
  const existing = await redis.hget(CHALLENGE_FLAGS_KEY, key);
  if (!existing) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const reviewedAt = new Date().toISOString();
  const cleared = { ...existing, flags: [], lastReview: { decision, reviewedBy: email, reviewedAt } };

  if (decision === "invalid") {
    await redis.hset(INVALID_RESULTS_KEY, {
      [key]: { ...existing, reviewedBy: email, reviewedAt },
    });
  }
  await redis.hset(CHALLENGE_FLAGS_KEY, { [key]: cleared });

  return Response.json({ key, decision });
}
