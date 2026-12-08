-- Pilates add-on, part 3: class content stored in Supabase, so members see what the trainer
-- enters in /admin. Until now it was saved only in the trainer's own browser.
-- Paste this whole file into the Supabase SQL Editor and run it, after the two earlier Pilates
-- files (20261208000000_pilates_addon.sql, 20261209000000_pilates_entitlements.sql).
-- Safe to run more than once.
--
--   pilates_class_content   one row per class: title, Today's Focus, equipment, exercise list
--   pilates_media           video links and image URLs for Pilates pages, by the app's media key
--   storage: pilates-media  the image files themselves (public bucket, trainer-only uploads)
--
-- Who can do what, enforced by the database:
--   read    the trainer, and members with a running trial or an active subscription
--   write   the trainer only (emails listed in app_trainers)

begin;

-- ---------------------------------------------------------------------------------------------
-- Trainers. Keep in step with TRAINER_EMAILS in app/lib/trainerAccess.js. Not readable through
-- the API; only is_trainer() looks at it.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.app_trainers (
  email text primary key check (email = lower(email))
);
alter table public.app_trainers enable row level security;
revoke all on table public.app_trainers from anon, authenticated;

insert into public.app_trainers (email) values ('carlosa.canalesjr@gmail.com')
on conflict (email) do nothing;

-- Email from the caller's verified Supabase token. Emails are unique per account in Supabase Auth,
-- so no one else can sign up with a trainer's address.
create or replace function public.is_trainer()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.app_trainers t
    where t.email = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );
$$;

-- Same rule as get_pilates_access(), as a plain yes/no for row-level security.
create or replace function public.pilates_has_access()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    exists (
      select 1 from public.pilates_subscriptions s
      where s.user_id = (select auth.uid())
        and s.trial_started_at is not null
        and now() < s.trial_started_at + public.pilates_trial_length()
    )
    or exists (
      select 1 from public.pilates_entitlements e
      where e.user_id = (select auth.uid())
        and public.pilates_entitlement_is_live(e.status, e.current_period_end)
    )
  );
$$;

-- Stamps who changed a row and when.
create or replace function public.pilates_touch_row()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Class content. `content` is the same JSON the app builds in buildBaseClass()
-- (app/lib/pilates/pilatesContent.js): label, focus, equipment, warmup, exercises, cooldown.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.pilates_class_content (
  class_type   text not null check (class_type ~ '^[a-z0-9-]{1,40}$'),
  class_number int  not null check (class_number between 1 and 100),
  content      jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 100000),
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  primary key (class_type, class_number)
);

-- ---------------------------------------------------------------------------------------------
-- Video links and image URLs, keyed like the app's MediaContext (e.g. pilates-video:mat:1,
-- exercise:pilates:mat:1:exercises:0, program-hero:pilates).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.pilates_media (
  media_key  text primary key
             check (char_length(media_key) <= 200
                    and media_key ~ '^(pilates-[a-z-]+:|exercise:pilates:|program-hero:pilates$)'),
  image_url  text check (image_url is null or image_url ~ '^https://'),
  video_url  text check (video_url is null or video_url ~ '^https?://'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

do $$
declare
  t text;
begin
  foreach t in array array['pilates_class_content', 'pilates_media'] loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop trigger if exists touch_row on public.%I', t);
    execute format('create trigger touch_row before insert or update on public.%I
                    for each row execute function public.pilates_touch_row()', t);

    execute format('drop policy if exists "Trainer and members with access can read" on public.%I', t);
    execute format('create policy "Trainer and members with access can read" on public.%I
                    for select to authenticated
                    using ((select public.is_trainer()) or (select public.pilates_has_access()))', t);

    execute format('drop policy if exists "Trainer can add" on public.%I', t);
    execute format('create policy "Trainer can add" on public.%I
                    for insert to authenticated with check ((select public.is_trainer()))', t);

    execute format('drop policy if exists "Trainer can change" on public.%I', t);
    execute format('create policy "Trainer can change" on public.%I
                    for update to authenticated
                    using ((select public.is_trainer())) with check ((select public.is_trainer()))', t);

    execute format('drop policy if exists "Trainer can delete" on public.%I', t);
    execute format('create policy "Trainer can delete" on public.%I
                    for delete to authenticated using ((select public.is_trainer()))', t);

    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Image files. Public bucket so <img> tags can load them directly; only the trainer can upload,
-- replace, or delete. SVG isn't allowed (it can carry scripts).
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pilates-media', 'pilates-media', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Trainer can read Pilates media" on storage.objects;
create policy "Trainer can read Pilates media" on storage.objects
  for select to authenticated
  using (bucket_id = 'pilates-media' and (select public.is_trainer()));

drop policy if exists "Trainer can upload Pilates media" on storage.objects;
create policy "Trainer can upload Pilates media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'pilates-media' and (select public.is_trainer()));

drop policy if exists "Trainer can replace Pilates media" on storage.objects;
create policy "Trainer can replace Pilates media" on storage.objects
  for update to authenticated
  using (bucket_id = 'pilates-media' and (select public.is_trainer()))
  with check (bucket_id = 'pilates-media' and (select public.is_trainer()));

drop policy if exists "Trainer can delete Pilates media" on storage.objects;
create policy "Trainer can delete Pilates media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'pilates-media' and (select public.is_trainer()));

revoke execute on function public.is_trainer() from public, anon;
revoke execute on function public.pilates_has_access() from public, anon;
grant execute on function public.is_trainer() to authenticated;
grant execute on function public.pilates_has_access() to authenticated;

commit;
