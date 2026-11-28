import { getRedis, PENALTIES_KEY } from "@/app/lib/kv";
import { isTrainerEmail } from "@/app/lib/trainerAccess";

export const dynamic = "force-dynamic";

// Admin only: every user with at least one invalid result, most penalties first.
export async function GET(request) {
  if (!isTrainerEmail(request.headers.get("x-user-email"))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const all = Object.values((await getRedis().hgetall(PENALTIES_KEY)) || {});
  return Response.json(all.sort((a, b) => b.count - a.count));
}
