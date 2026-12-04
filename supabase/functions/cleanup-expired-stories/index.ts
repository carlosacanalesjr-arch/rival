// Hourly cleanup for 24-hour Stories, invoked by the pg_cron job in
// supabase/migrations/20261203000000_stories.sql.
//
// 1. Expired stories: remove their files through the Storage API, then delete the rows (tags,
//    views cascade; reports keep their snapshot).
// 2. Orphaned files over a day old with no story row (failed posts, missed removals).
//
// Deploy:
//   supabase functions deploy cleanup-expired-stories --no-verify-jwt
//   supabase secrets set STORIES_CLEANUP_SECRET=<same value as the Vault secret>
// JWT verification is off because pg_cron calls it with the shared secret header instead.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided to Edge Functions automatically.

import { createClient } from "npm:@supabase/supabase-js@2";

const BATCH = 500;

Deno.serve(async (req) => {
  const secret = Deno.env.get("STORIES_CLEANUP_SECRET");
  if (!secret || req.headers.get("x-cleanup-secret") !== secret) {
    return new Response("Forbidden", { status: 403 });
  }

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let storiesDeleted = 0;
  let filesDeleted = 0;

  // Loop in batches so a backlog (e.g. the job was down for a while) drains in one run.
  for (;;) {
    const { data: expired, error } = await admin
      .from("stories")
      .select("id, media_url")
      .lte("expires_at", new Date().toISOString())
      .limit(BATCH);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    if (!expired.length) break;

    const { data: removed, error: removeError } = await admin.storage
      .from("stories")
      .remove(expired.map((s) => s.media_url));
    if (removeError) return Response.json({ error: removeError.message }, { status: 500 });
    filesDeleted += removed?.length ?? 0;

    // Rows go only after their files are gone, so a failed run never strands files.
    const { error: deleteError } = await admin
      .from("stories")
      .delete()
      .in("id", expired.map((s) => s.id));
    if (deleteError) return Response.json({ error: deleteError.message }, { status: 500 });
    storiesDeleted += expired.length;

    if (expired.length < BATCH) break;
  }

  const { data: orphans, error: orphanError } = await admin.rpc("stories_orphaned_objects");
  if (orphanError) return Response.json({ error: orphanError.message }, { status: 500 });
  if (orphans?.length) {
    const { data: removed, error } = await admin.storage.from("stories").remove(orphans);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    filesDeleted += removed?.length ?? 0;
  }

  return Response.json({ storiesDeleted, filesDeleted });
});
