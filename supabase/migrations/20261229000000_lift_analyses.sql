-- Lift analyzer (Olympic Weightlifting): "Save to my lifts" and the My lifts history.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
-- Needs nothing else first.
--
-- Until it's run, the analyzer still works (the analysis runs on the member's phone and nothing
-- is stored): "Save to my lifts" says saving isn't available yet and My lifts is empty.
--
--   lift_analyses   one row per saved lift: the numbers (metrics), the skeleton + bar path drawn
--                   over the video (overlay), the AI coaching tips if any, and where the video is
--                   stored (video_path, null when the member saved the numbers only). Private:
--                   each member sees, saves and deletes only their own.
--   lift-videos     private storage bucket for saved videos, in a folder per member. 50 MB cap:
--                   keep in step with MAX_SAVED_VIDEO_MB in app/lib/liftAnalyzer/liftConfig.js.
--                   Videos are only ever opened through short-lived signed links.

begin;

create table if not exists public.lift_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lift_type text not null check (lift_type in ('snatch', 'clean_jerk')),
  plate_diameter_cm numeric not null check (plate_diameter_cm between 10 and 60),
  metrics jsonb not null,
  overlay jsonb,
  ai_tips jsonb,
  video_path text,
  created_at timestamptz not null default now()
);

create index if not exists lift_analyses_user_created_idx on public.lift_analyses (user_id, created_at desc);

alter table public.lift_analyses enable row level security;

drop policy if exists "lift_analyses_select_own" on public.lift_analyses;
create policy "lift_analyses_select_own" on public.lift_analyses for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "lift_analyses_insert_own" on public.lift_analyses;
create policy "lift_analyses_insert_own" on public.lift_analyses for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "lift_analyses_update_own" on public.lift_analyses;
create policy "lift_analyses_update_own" on public.lift_analyses for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "lift_analyses_delete_own" on public.lift_analyses;
create policy "lift_analyses_delete_own" on public.lift_analyses for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.lift_analyses from anon;
grant select, insert, update, delete on public.lift_analyses to authenticated;

-- Saved videos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lift-videos', 'lift-videos', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "lift_videos_insert_own" on storage.objects;
create policy "lift_videos_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'lift-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "lift_videos_read_own" on storage.objects;
create policy "lift_videos_read_own" on storage.objects for select to authenticated
  using (bucket_id = 'lift-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "lift_videos_delete_own" on storage.objects;
create policy "lift_videos_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'lift-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;

-- Make the new table visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
