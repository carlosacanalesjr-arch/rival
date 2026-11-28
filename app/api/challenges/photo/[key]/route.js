import { getRedis, RESULT_PHOTOS_KEY } from "@/app/lib/kv";

export const dynamic = "force-dynamic";

// Serves a result's proof photo as a real image so leaderboards and the admin page can use a
// plain <img src>. Addressed by `${challengeId}:${userId}` (not guessable from anything public
// except the leaderboard itself, which only joined members can load). Only raster types are
// ever stored (see the result route), and nosniff stops a browser from reinterpreting them.
export async function GET(_request, { params }) {
  const key = decodeURIComponent((await params).key);
  const dataUrl = await getRedis().hget(RESULT_PHOTOS_KEY, key);
  const match = typeof dataUrl === "string" && dataUrl.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/);
  if (!match) return new Response("Not found", { status: 404 });

  return new Response(Buffer.from(match[2], "base64"), {
    headers: {
      "Content-Type": match[1],
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
