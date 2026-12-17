// Server-only. Points celebration messages (wording and tier rules: app/lib/pointsMessages.js).
//
// Every time a member earns points (addPoints in challengeStore.js, for a reason in
// CELEBRATED_REASONS), the award is queued twice:
//   - for the pop-up (pointsCelebrationsKey), shown the next time the app checks
//     (/api/points/celebration). Everything queued is added up into one message.
//   - for the notification bell (pointsNoticeInboxKey), delivered when the member next opens the
//     app, if their "Points updates" setting is on. Awards often land during someone else's
//     request (placement bonuses are paid lazily), when this member's settings can't be read.
// Joining a challenge queues its pending points for the pop-up only (a smaller message).
//
// "Shop now" prompts don't nag: a tier's "unlocked" message shows once, and again only after the
// member's spendable points dropped below that tier and came back (POINTS_TIER_PROMPTS_KEY).
import { getRedis, pointsCelebrationsKey, pointsNoticeInboxKey, POINTS_TIER_PROMPTS_KEY } from "@/app/lib/kv";
import { awardNotification, reachedTierPercents, tierStatus } from "@/app/lib/pointsMessages";

const newId = () => `pc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const QUEUE_TTL_S = 60 * 60 * 24 * 60; // unseen messages are dropped after 60 days

async function queue(key, entry) {
  const redis = getRedis();
  await redis.hset(key, { [entry.id]: entry });
  await redis.expire(key, QUEUE_TTL_S);
}

// Forgets "unlocked" prompts for tiers the balance is below now, so reaching them again prompts
// again. Call whenever spendable points go down (spending) or are about to be compared.
export async function forgetTiersBelow(userId, spendable) {
  const redis = getRedis();
  const prompted = (await redis.hget(POINTS_TIER_PROMPTS_KEY, userId)) || [];
  const reached = new Set(reachedTierPercents(spendable));
  const kept = prompted.filter((p) => reached.has(p));
  if (kept.length !== prompted.length) await redis.hset(POINTS_TIER_PROMPTS_KEY, { [userId]: kept });
  return kept;
}

// An award just paid. `spendable` is the balance after it, `spendableBefore` before it.
export async function queuePointsAward(userId, { reason, points, challenge, program, rank, spendable, spendableBefore }) {
  // Dropped below a tier before this award (e.g. spent points): forget its prompt first.
  await forgetTiersBelow(userId, spendableBefore);
  const award = {
    id: newId(),
    type: "award",
    reason,
    points,
    spendable,
    challengeTitle: challenge?.title ?? null,
    programTitle: program?.title ?? null,
    rank: rank ?? null,
    at: new Date().toISOString(),
  };
  await queue(pointsCelebrationsKey(userId), award);
  await queue(pointsNoticeInboxKey(userId), award);
}

// Points that are pending (joined a challenge; they're earned when it's finished).
export async function queuePendingPoints(userId, { points, challenge }) {
  if (!(points > 0)) return;
  await queue(pointsCelebrationsKey(userId), {
    id: newId(),
    type: "pending",
    points,
    challengeTitle: challenge?.title ?? null,
    at: new Date().toISOString(),
  });
}

// Puts queued awards in the bell, if "Points updates" is on (`prefs` from getNotificationPrefs;
// null = couldn't read them, so they wait). Returns how many were added to the bell.
// `notify` is passed in (challengeStore.js) to keep this module free of a circular import.
export async function deliverPointsNotices(userId, prefs, notify) {
  if (!prefs) return 0;
  const redis = getRedis();
  const key = pointsNoticeInboxKey(userId);
  const queued = (await redis.hgetall(key)) || {};
  let delivered = 0;
  for (const id of Object.keys(queued).sort()) {
    // Claim each one first, so two app loads at once can't both deliver it.
    if (!(await redis.hdel(key, id))) continue;
    if (!prefs.pointsUpdates) continue;
    await notify(userId, { ...awardNotification(queued[id]), action: { type: "open_shop" } });
    delivered += 1;
  }
  return delivered;
}

// The pop-up to show now, or null. `spendable` is the member's balance now.
// Returns { ids, earned, pending, spendable, tier }.
export async function readCelebration(userId, spendable) {
  const queued = Object.values((await getRedis().hgetall(pointsCelebrationsKey(userId))) || {});
  if (queued.length === 0) return null;
  const earned = queued.filter((e) => e.type === "award").reduce((sum, e) => sum + (Number(e.points) || 0), 0);
  const pending = queued.filter((e) => e.type === "pending").reduce((sum, e) => sum + (Number(e.points) || 0), 0);
  const prompted = await forgetTiersBelow(userId, spendable);
  return {
    ids: queued.map((e) => e.id),
    earned,
    pending,
    spendable,
    tier: earned > 0 ? tierStatus(spendable, prompted) : null,
  };
}

// The member saw the pop-up: clears what it showed, and remembers every tier their balance has
// reached, so its "unlocked" prompt doesn't show again (it only shows after an award).
export async function markCelebrationSeen(userId, ids, spendable) {
  const redis = getRedis();
  const key = pointsCelebrationsKey(userId);
  const queued = (await redis.hgetall(key)) || {};
  const seen = (Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string" && queued[id]);
  if (seen.length === 0) return;
  await redis.hdel(key, ...seen);
  if (!seen.some((id) => queued[id].type === "award")) return;
  const prompted = await forgetTiersBelow(userId, spendable);
  const all = [...new Set([...prompted, ...reachedTierPercents(spendable)])];
  if (all.length !== prompted.length) await redis.hset(POINTS_TIER_PROMPTS_KEY, { [userId]: all });
}
