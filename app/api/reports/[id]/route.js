import { getRedis, REPORTS_KEY } from "@/app/lib/kv";
import { getVerifiedUser } from "@/app/lib/server/auth";

export const dynamic = "force-dynamic";

// Only "mark as reviewed" today, but PATCH (not PUT) since it's a partial update of one field.
export async function PATCH(request, { params }) {
  if (!(await getVerifiedUser(request))?.isAdmin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const redis = getRedis();
  const existing = await redis.hget(REPORTS_KEY, id);
  if (!existing) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const updated = { ...existing, reviewed: true };
  await redis.hset(REPORTS_KEY, { [id]: updated });
  return Response.json(updated);
}
