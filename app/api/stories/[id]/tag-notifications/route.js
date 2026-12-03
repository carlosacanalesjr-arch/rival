import { getRedis, storyTagNotifiedKey } from "@/app/lib/kv";
import { getUserSupabase, getVerifiedUser, unauthorized, forbidden } from "@/app/lib/server/auth";
import { notify } from "@/app/lib/server/challengeStore";

export const dynamic = "force-dynamic";

// Called by the poster's browser right after it creates a story and its tags (both written
// straight to Supabase under RLS). Notifies each tagged user once. Everything is read back as the
// caller, so the tags are exactly the ones RLS let them create, and only the owner gets through.
export async function POST(request, { params }) {
  const caller = await getVerifiedUser(request);
  if (!caller) return unauthorized();

  const { id } = await params;
  const db = getUserSupabase(request);

  const { data: story, error } = await db.from("stories").select("id, user_id").eq("id", id).maybeSingle();
  if (error) {
    console.error(error);
    return Response.json({ error: "Couldn't load the story" }, { status: 500 });
  }
  if (!story) return Response.json({ error: "Not found" }, { status: 404 });
  if (story.user_id !== caller.userId) return forbidden();

  const [{ data: tags, error: tagsError }, { data: me }] = await Promise.all([
    db.from("story_tags").select("tagged_user_id").eq("story_id", id),
    db.rpc("story_profiles", { ids: [caller.userId] }),
  ]);
  if (tagsError) {
    console.error(tagsError);
    return Response.json({ error: "Couldn't load tags" }, { status: 500 });
  }

  const name = me?.[0]?.full_name || me?.[0]?.username || "Someone";
  const redis = getRedis();
  let notified = 0;
  for (const { tagged_user_id: userId } of tags) {
    const first = await redis.set(storyTagNotifiedKey(id, userId), 1, { nx: true, ex: 60 * 60 * 48 });
    if (!first) continue;
    await notify(userId, {
      title: "You were tagged in a story",
      body: `${name} tagged you in their story. It disappears in 24 hours.`,
      action: { type: "story_tag", storyId: id },
    });
    notified++;
  }
  return Response.json({ notified });
}
