-- 24-hour Stories: tables, RLS, private storage bucket, and the hourly cleanup job.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Before the cron job at the bottom can
-- delete files, deploy the cleanup Edge Function and add its two Vault secrets — see
-- supabase/functions/cleanup-expired-stories/index.ts.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table if not exists public.stories (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  -- Object key inside the private "stories" bucket (`<user_id>/<file>`), not a public URL: the
  -- client turns it into a short-lived signed URL, so block rules also apply to the media.
  media_url         text not null unique,
  media_type        text not null check (media_type in ('image', 'video')),
  caption           text check (char_length(caption) <= 300),
  location_name     text check (char_length(location_name) <= 200),
  location_type     text check (location_type in ('gym', 'park', 'city')),
  location_place_id text,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null default (now() + interval '24 hours'),
  check ((location_name is null) = (location_type is null))
);
create index if not exists stories_expires_at_idx on public.stories (expires_at);
create index if not exists stories_user_id_idx on public.stories (user_id, created_at);

create table if not exists public.story_tags (
  story_id       uuid not null references public.stories (id) on delete cascade,
  tagged_user_id uuid not null references auth.users (id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (story_id, tagged_user_id)
);
create index if not exists story_tags_tagged_user_idx on public.story_tags (tagged_user_id);

create table if not exists public.story_views (
  story_id  uuid not null references public.stories (id) on delete cascade,
  viewer_id uuid not null references auth.users (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
create index if not exists story_views_viewer_idx on public.story_views (viewer_id);

-- Reports outlive the story (stories are deleted after 24h), so they keep a snapshot of who
-- posted it and what it said, and story_id goes null instead of cascading.
create table if not exists public.story_reports (
  id               uuid primary key default gen_random_uuid(),
  story_id         uuid references public.stories (id) on delete set null,
  reporter_id      uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid references auth.users (id) on delete set null,
  caption_snapshot text,
  reason           text not null check (char_length(reason) between 1 and 50),
  note             text check (char_length(note) <= 1000),
  created_at       timestamptz not null default now(),
  unique (story_id, reporter_id)
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

-- True when either user has blocked the other. SECURITY DEFINER because a blocked user can't
-- read the block row (RLS only shows blockers their own blocks), yet must still be filtered.
create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.user_blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;

-- Whether the current user may see this story right now.
create or replace function public.can_view_story(s_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.stories s
    where s.id = s_id
      and s.expires_at > now()
      and (select auth.uid()) is not null
      and not public.is_blocked_between(s.user_id, (select auth.uid()))
  );
$$;

-- Server-owned timestamps and a real uploaded file: clients can't extend a story's life, and the
-- size limits (images 10MB, videos 50MB) are enforced here against the object Storage recorded,
-- not against anything the client claims.
create or replace function public.stories_before_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  obj_owner uuid;
  obj_size  bigint;
  obj_mime  text;
begin
  new.created_at := now();
  new.expires_at := now() + interval '24 hours';

  select o.owner_id::uuid, (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype'
    into obj_owner, obj_size, obj_mime
  from storage.objects o
  where o.bucket_id = 'stories' and o.name = new.media_url;

  if not found then
    raise exception 'Upload the media file before creating the story';
  end if;
  if obj_owner is distinct from new.user_id then
    raise exception 'Media file belongs to another user';
  end if;
  if new.media_type = 'image' and (obj_mime not like 'image/%' or obj_size > 10 * 1024 * 1024) then
    raise exception 'Images must be 10MB or smaller';
  end if;
  if new.media_type = 'video' and (obj_mime not like 'video/%' or obj_size > 50 * 1024 * 1024) then
    raise exception 'Videos must be 50MB or smaller';
  end if;
  return new;
end;
$$;

drop trigger if exists stories_before_insert on public.stories;
create trigger stories_before_insert
  before insert on public.stories
  for each row execute function public.stories_before_insert();

-- Public-facing profile fields for story avatars and tag names. profiles' own RLS may only expose
-- a user's own row, so this returns just the display fields, and nothing for blocked users.
create or replace function public.story_profiles(ids uuid[])
returns table (id uuid, full_name text, username text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.full_name, p.username
  from public.profiles p
  where p.id = any (ids)
    and (select auth.uid()) is not null
    and not public.is_blocked_between(p.id, (select auth.uid()));
$$;

-- Tag search by name or username, excluding yourself and anyone on either side of a block.
create or replace function public.search_story_taggable_users(q text)
returns table (id uuid, full_name text, username text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.full_name, p.username
  from public.profiles p
  where (select auth.uid()) is not null
    and char_length(trim(q)) >= 2
    and p.id <> (select auth.uid())
    and (p.full_name ilike '%' || trim(q) || '%' or p.username ilike '%' || trim(q) || '%')
    and not public.is_blocked_between(p.id, (select auth.uid()))
  order by p.full_name nulls last
  limit 10;
$$;

-- For the cleanup function: files with no story row that are over a day old — uploads from posts
-- that failed halfway, or files whose story was deleted but whose removal didn't go through.
create or replace function public.stories_orphaned_objects()
returns setof text
language sql stable security definer set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'stories'
    and o.created_at < now() - interval '25 hours'
    and not exists (select 1 from public.stories s where s.media_url = o.name)
  limit 1000;
$$;
revoke execute on function public.stories_orphaned_objects() from public, anon, authenticated;
grant execute on function public.stories_orphaned_objects() to service_role;

revoke execute on function public.is_blocked_between(uuid, uuid) from public, anon;
revoke execute on function public.can_view_story(uuid) from public, anon;
revoke execute on function public.story_profiles(uuid[]) from public, anon;
revoke execute on function public.search_story_taggable_users(text) from public, anon;
revoke execute on function public.stories_before_insert() from public, anon, authenticated;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;
grant execute on function public.can_view_story(uuid) to authenticated;
grant execute on function public.story_profiles(uuid[]) to authenticated;
grant execute on function public.search_story_taggable_users(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------------------------

alter table public.stories       enable row level security;
alter table public.story_tags    enable row level security;
alter table public.story_views   enable row level security;
alter table public.story_reports enable row level security;
alter table public.user_blocks   enable row level security;

-- stories: any signed-in user sees unexpired stories, minus blocks in either direction.
-- Only the owner can create or delete; nobody can update (no policy).
drop policy if exists "stories_select" on public.stories;
create policy "stories_select" on public.stories for select to authenticated
  using (expires_at > now() and not public.is_blocked_between(user_id, (select auth.uid())));

drop policy if exists "stories_insert_own" on public.stories;
create policy "stories_insert_own" on public.stories for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "stories_delete_own" on public.stories;
create policy "stories_delete_own" on public.stories for delete to authenticated
  using (user_id = (select auth.uid()));

-- story_tags: visible with the story. The story owner adds tags (not themselves, nobody they're
-- blocked with); the owner or the tagged user can remove one.
drop policy if exists "story_tags_select" on public.story_tags;
create policy "story_tags_select" on public.story_tags for select to authenticated
  using (public.can_view_story(story_id));

drop policy if exists "story_tags_insert_owner" on public.story_tags;
create policy "story_tags_insert_owner" on public.story_tags for insert to authenticated
  with check (
    exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid()))
    and tagged_user_id <> (select auth.uid())
    and not public.is_blocked_between(tagged_user_id, (select auth.uid()))
  );

drop policy if exists "story_tags_delete" on public.story_tags;
create policy "story_tags_delete" on public.story_tags for delete to authenticated
  using (
    tagged_user_id = (select auth.uid())
    or exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid()))
  );

-- story_views: you record and read your own views; owners see who viewed their stories.
drop policy if exists "story_views_select" on public.story_views;
create policy "story_views_select" on public.story_views for select to authenticated
  using (
    viewer_id = (select auth.uid())
    or exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid()))
  );

drop policy if exists "story_views_insert_own" on public.story_views;
create policy "story_views_insert_own" on public.story_views for insert to authenticated
  with check (viewer_id = (select auth.uid()) and public.can_view_story(story_id));

-- story_reports: file reports on stories you can see; read back only your own. Moderators read
-- the table with the service role (dashboard / SQL editor).
drop policy if exists "story_reports_insert_own" on public.story_reports;
create policy "story_reports_insert_own" on public.story_reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and public.can_view_story(story_id));

drop policy if exists "story_reports_select_own" on public.story_reports;
create policy "story_reports_select_own" on public.story_reports for select to authenticated
  using (reporter_id = (select auth.uid()));

-- user_blocks: manage your own block list.
drop policy if exists "user_blocks_select_own" on public.user_blocks;
create policy "user_blocks_select_own" on public.user_blocks for select to authenticated
  using (blocker_id = (select auth.uid()));

drop policy if exists "user_blocks_insert_own" on public.user_blocks;
create policy "user_blocks_insert_own" on public.user_blocks for insert to authenticated
  with check (blocker_id = (select auth.uid()));

drop policy if exists "user_blocks_delete_own" on public.user_blocks;
create policy "user_blocks_delete_own" on public.user_blocks for delete to authenticated
  using (blocker_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Storage: private "stories" bucket, 50MB hard cap (images are held to 10MB by the trigger above)
-- ---------------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'stories', 'stories', false, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Upload only into your own folder: `<your user id>/<file>`.
drop policy if exists "stories_objects_insert_own" on storage.objects;
create policy "stories_objects_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Read (and so sign URLs for) your own files, or files of stories you're allowed to see.
drop policy if exists "stories_objects_select" on storage.objects;
create policy "stories_objects_select" on storage.objects for select to authenticated
  using (
    bucket_id = 'stories'
    and (
      owner_id = (select auth.uid())::text
      or exists (
        select 1 from public.stories s
        where s.media_url = name
          and s.expires_at > now()
          and not public.is_blocked_between(s.user_id, (select auth.uid()))
      )
    )
  );

-- Delete your own files (used when you delete a story, or a post fails halfway).
drop policy if exists "stories_objects_delete_own" on storage.objects;
create policy "stories_objects_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'stories' and owner_id = (select auth.uid())::text);

-- ---------------------------------------------------------------------------------------------
-- Hourly cleanup (pg_cron + pg_net -> Edge Function)
--
-- Supabase blocks deleting storage.objects rows from SQL (that would orphan the actual files), so
-- the job calls the cleanup-expired-stories Edge Function, which removes the files through the
-- Storage API and then deletes the rows. Needs two Vault secrets:
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<random string>', 'stories_cleanup_secret');
-- ---------------------------------------------------------------------------------------------

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('cleanup-expired-stories')
where exists (select 1 from cron.job where jobname = 'cleanup-expired-stories');

select cron.schedule(
  'cleanup-expired-stories',
  '0 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/cleanup-expired-stories',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cleanup-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'stories_cleanup_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
