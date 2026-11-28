import { getRedis, PENALTIES_KEY } from "@/app/lib/kv";
import { getVerifiedUser } from "@/app/lib/server/auth";

export const dynamic = "force-dynamic";

// Admin only: every user with at least one invalid result, most penalties first.
export async function GET(request) {
  if (!(await getVerifiedUser(request))?.isAdmin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const all = Object.values((await getRedis().hgetall(PENALTIES_KEY)) || {});
  return Response.json(all.sort((a, b) => b.count - a.count));
}
