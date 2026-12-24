import { getVerifiedUser } from "@/app/lib/server/auth";
import { getRedis } from "@/app/lib/kv";
import { isYouTubeId } from "@/app/lib/guideVideos";

export const dynamic = "force-dynamic";

// Is a guide video still watchable here? Asks YouTube's public oEmbed endpoint (no download, no
// key): 200 = yes; 401/403 (private, or embedding turned off) and 400/404 (removed) = no. Anything
// else (YouTube unreachable) = unknown, and the player is shown (it hides itself on an error).
// Remembered for a few hours per video.
const HOURS = 6;

async function check(id) {
  const target = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
  try {
    const res = await fetch(target, { signal: AbortSignal.timeout(4000), cache: "no-store" });
    if (res.ok) return true;
    if ([400, 401, 403, 404].includes(res.status)) return false;
    return null;
  } catch {
    return null;
  }
}

export async function GET(request) {
  const caller = await getVerifiedUser(request);
  if (!caller) return Response.json({ error: "Sign in first" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("v") || "";
  if (!isYouTubeId(id)) return Response.json({ available: false });
  const key = `rival:yt-available:${id}`;
  const redis = getRedis();
  const cached = await redis.get(key).catch(() => null);
  if (cached === "yes" || cached === "no") return Response.json({ available: cached === "yes" });
  const available = await check(id);
  if (available !== null) await redis.set(key, available ? "yes" : "no", { ex: HOURS * 3600 }).catch(() => {});
  return Response.json({ available });
}
