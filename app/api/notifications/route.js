import { getRedis, notificationsKey } from "@/app/lib/kv";
import { getVerifiedUser } from "@/app/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json([]);
  const all = Object.values((await getRedis().hgetall(notificationsKey(caller.userId))) || {});
  return Response.json(all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}

// Marks every notification read.
export async function PATCH(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const redis = getRedis();
  const key = notificationsKey(caller.userId);
  const all = (await redis.hgetall(key)) || {};
  const unread = Object.values(all).filter((n) => !n.read);
  if (unread.length) await redis.hset(key, Object.fromEntries(unread.map((n) => [n.id, { ...n, read: true }])));
  return Response.json({ updated: unread.length });
}
