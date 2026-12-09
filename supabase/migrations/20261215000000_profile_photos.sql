-- Profile photos: every member can upload one photo (Settings), shown on challenge leaderboards.
-- Paste this whole file into the Supabase SQL Editor and run it, after the Stories migration
-- (20261203000000_stories.sql, which defines is_blocked_between). Safe to run more than once.
--
--   profiles.avatar_path   object key of the member's photo in the "avatars" bucket
--                          (`<user id>/<file>.jpg`), or null for initials
--   storage: avatars       the photo files (public bucket so <img> tags load them directly)
--   challenge_profiles()   the photo paths for a list of members, for leaderboards
--
-- Who can do what, enforced by the database:
--   upload / replace / delete   only inside your own folder (`<your user id>/...`)
--   avatar_path                 can only point into your own folder (check constraint below)
--   read                        anyone with the link (public bucket); challenge_profiles() hides
--                               the photo of anyone on either side of a block with the caller

begin;

alter table public.profiles add column if not exists avatar_path text;

alter table public.profiles drop constraint if exists profiles_avatar_path_own_folder;
alter table public.profiles add constraint profiles_avatar_path_own_folder
  check (avatar_path is null or avatar_path ~ ('^' || id::text || '/[A-Za-z0-9._-]{1,100}$'));

-- ---------------------------------------------------------------------------------------------
-- Photo files. 2MB cap (the app uploads a 512px JPEG, well under it). SVG isn't allowed (it can
-- carry scripts).
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars_objects_insert_own" on storage.objects;
create policy "avatars_objects_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars_objects_update_own" on storage.objects;
create policy "avatars_objects_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars_objects_delete_own" on storage.objects;
create policy "avatars_objects_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------------------------
-- Leaderboard photos. The challenge API calls this as the signed-in member, so blocks apply.
-- ---------------------------------------------------------------------------------------------
create or replace function public.challenge_profiles(ids uuid[])
returns table (id uuid, avatar_path text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.avatar_path
  from public.profiles p
  where p.id = any (ids)
    and (select auth.uid()) is not null
    and not public.is_blocked_between(p.id, (select auth.uid()));
$$;

revoke execute on function public.challenge_profiles(uuid[]) from public, anon;
grant execute on function public.challenge_profiles(uuid[]) to authenticated;

commit;

-- Make the new column visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
