-- Strength challenges (app/lib/strengthChallenges.js). Paste this whole file into the Supabase SQL
-- Editor and run it. Safe to run more than once. Until it's run the app still works: training
-- plans show the defaults from strengthChallenges.js (and /admin/strength can't save changes),
-- and competitive challenges can't take video uploads yet.
--
--   strength_challenge_plans   the plan (sets / reps / rest) you edit at /admin/strength for each
--                              training challenge; no row means the default in the code
--   storage: challenge-videos  result videos for competitive challenges (private, 50 MB each)
--
-- Who can do what, enforced by the database:
--   plans    anyone can read; only trainers (app_trainers) can add, change or remove
--   videos   members upload and delete only inside their own folder (`<user id>/...`); any
--            signed-in member can watch them (leaderboards, so results can be reported)

begin;

-- ---------------------------------------------------------------------------------------------
-- Trainers. Also created by 20261210000000_pilates_content.sql; repeated here (unchanged) so this
-- file works on its own. Keep in step with TRAINER_EMAILS in app/lib/trainerAccess.js.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.app_trainers (
  email text primary key check (email = lower(email))
);
alter table public.app_trainers enable row level security;
revoke all on table public.app_trainers from anon, authenticated;

insert into public.app_trainers (email) values ('carlosa.canalesjr@gmail.com')
on conflict (email) do nothing;

create or replace function public.is_trainer()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.app_trainers t
    where t.email = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );
$$;

-- ---------------------------------------------------------------------------------------------
-- Training plans. `steps` is [{ "name", "sets", "reps", "rest" }] (all short strings).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.strength_challenge_plans (
  challenge_id text primary key check (challenge_id ~ '^[a-z0-9-]{1,80}$'),
  steps        jsonb not null default '[]'::jsonb
               check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 20),
  notes        text check (notes is null or char_length(notes) <= 1000),
  updated_at   timestamptz not null default now(),
  updated_by   text
);
alter table public.strength_challenge_plans enable row level security;

grant select on table public.strength_challenge_plans to anon, authenticated;
grant insert, update, delete on table public.strength_challenge_plans to authenticated;

drop policy if exists "Anyone can read strength plans" on public.strength_challenge_plans;
create policy "Anyone can read strength plans" on public.strength_challenge_plans
  for select to anon, authenticated using (true);

drop policy if exists "Trainers can add strength plans" on public.strength_challenge_plans;
create policy "Trainers can add strength plans" on public.strength_challenge_plans
  for insert to authenticated with check ((select public.is_trainer()));

drop policy if exists "Trainers can change strength plans" on public.strength_challenge_plans;
create policy "Trainers can change strength plans" on public.strength_challenge_plans
  for update to authenticated using ((select public.is_trainer())) with check ((select public.is_trainer()));

drop policy if exists "Trainers can remove strength plans" on public.strength_challenge_plans;
create policy "Trainers can remove strength plans" on public.strength_challenge_plans
  for delete to authenticated using ((select public.is_trainer()));

-- ---------------------------------------------------------------------------------------------
-- Result videos. 50 MB cap: keep in step with MAX_VIDEO_MB in app/lib/strengthChallenges.js.
-- (50 MB is also the largest single upload on Supabase's free plan.)
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('challenge-videos', 'challenge-videos', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "challenge_videos_insert_own" on storage.objects;
create policy "challenge_videos_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'challenge-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "challenge_videos_delete_own" on storage.objects;
create policy "challenge_videos_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'challenge-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "challenge_videos_read_signed_in" on storage.objects;
create policy "challenge_videos_read_signed_in" on storage.objects for select to authenticated
  using (bucket_id = 'challenge-videos');

commit;

-- Make the new table visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
