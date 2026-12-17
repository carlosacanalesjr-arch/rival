-- Program images (hero banners, week cards, day thumbnails, exercise thumbnails) stored in Supabase,
-- so members see them on every device. Until now they were saved only in the trainer's own browser.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
--
-- Until it's run the app works as before: images save in the trainer's browser only, and
-- /admin says to run this file.
--
--   program_images            one row per image: where it goes (program, level, month, week, day,
--                             section, exercise), its public URL, the original (for re-cropping)
--                             and the crop position. Everyone can read it; only the trainer writes.
--   storage: program-images   the image files themselves (public bucket, trainer-only uploads)
--
-- Where an image goes:
--   kind      'hero' (program banner, every level), 'week' (week card), 'day' (day thumbnail),
--             'exercise' (exercise thumbnail)
--   level_key 'flat' = every level that has no image of its own; 'Intermediate' = one level;
--             'Beginner~Police' = a level with an agency focus. Members see their level + focus's
--             image, else their level's, else the shared ('flat') one. Null only for 'hero'.
--   month     worked out from the week (weeks 1-4 are month 1, 5-8 month 2, ...)
--   section   'warm-up', 'exercises' or 'cooldown'; item_index is the exercise's position in it
--
-- media_key is the app's name for the spot (e.g. 'day-thumb:p8:Intermediate:3:2'). It's always
-- rebuilt from the columns above, so the two can't disagree.

begin;

-- The admin (also created by earlier migrations; repeated so this file works on its own). Keep
-- in step with TRAINER_EMAILS in app/lib/trainerAccess.js.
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
revoke execute on function public.is_trainer() from public, anon;
grant execute on function public.is_trainer() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------------------------
create table if not exists public.program_images (
  media_key          text primary key,
  kind               text not null check (kind in ('hero', 'week', 'day', 'exercise')),
  program_id         text not null check (program_id ~ '^[A-Za-z0-9_-]{1,80}$' and program_id <> 'pilates'),
  level_key          text check (level_key is null or (char_length(level_key) between 1 and 40 and level_key !~ '[:/]')),
  month              int generated always as ((week + 3) / 4) stored,
  week               int check (week between 1 and 104),
  day                int check (day between 1 and 7),
  section            text check (section is null or section ~ '^[a-z0-9-]{1,40}$'),
  item_index         int check (item_index between 0 and 199),
  image_url          text not null check (image_url ~ '^https://'),
  image_original_url text check (image_original_url is null or image_original_url ~ '^https://'),
  image_crop         jsonb check (image_crop is null or jsonb_typeof(image_crop) = 'object'),
  updated_at         timestamptz not null default now(),
  updated_by         uuid,
  -- Each kind fills in exactly the place columns it needs.
  constraint program_images_place check (
    case kind
      when 'hero' then level_key is null and week is null and day is null and section is null and item_index is null
      when 'week' then level_key is not null and week is not null and day is null and section is null and item_index is null
      when 'day' then level_key is not null and week is not null and day is not null and section is null and item_index is null
      when 'exercise' then level_key is not null and week is not null and day is not null and section is not null and item_index is not null
    end
  )
);

create index if not exists program_images_program_idx on public.program_images (program_id, level_key);

-- Rebuilds media_key from the place columns and stamps who changed the row and when.
create or replace function public.program_images_touch()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.media_key := case new.kind
    when 'hero' then 'program-hero:' || new.program_id
    when 'week' then concat_ws(':', 'week-bg', new.program_id, new.level_key, new.week)
    when 'day' then concat_ws(':', 'day-thumb', new.program_id, new.level_key, new.week, new.day)
    else concat_ws(':', 'exercise', new.program_id, new.level_key, new.week, new.day, new.section, new.item_index)
  end;
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

drop trigger if exists touch_row on public.program_images;
create trigger touch_row before insert or update on public.program_images
  for each row execute function public.program_images_touch();

alter table public.program_images enable row level security;
revoke all on table public.program_images from anon, authenticated;
grant select on table public.program_images to anon, authenticated;
grant insert, update, delete on table public.program_images to authenticated;

drop policy if exists "Anyone can read program images" on public.program_images;
create policy "Anyone can read program images" on public.program_images
  for select to anon, authenticated using (true);

drop policy if exists "Trainer can add" on public.program_images;
create policy "Trainer can add" on public.program_images
  for insert to authenticated with check ((select public.is_trainer()));

drop policy if exists "Trainer can change" on public.program_images;
create policy "Trainer can change" on public.program_images
  for update to authenticated
  using ((select public.is_trainer())) with check ((select public.is_trainer()));

drop policy if exists "Trainer can delete" on public.program_images;
create policy "Trainer can delete" on public.program_images
  for delete to authenticated using ((select public.is_trainer()));

-- ---------------------------------------------------------------------------------------------
-- Image files. Public bucket so <img> tags load them directly on any device; only the trainer
-- can upload, replace, or delete. SVG isn't allowed (it can carry scripts).
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('program-images', 'program-images', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Trainer can read program images" on storage.objects;
create policy "Trainer can read program images" on storage.objects
  for select to authenticated
  using (bucket_id = 'program-images' and (select public.is_trainer()));

drop policy if exists "Trainer can upload program images" on storage.objects;
create policy "Trainer can upload program images" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'program-images' and (select public.is_trainer()));

drop policy if exists "Trainer can replace program images" on storage.objects;
create policy "Trainer can replace program images" on storage.objects
  for update to authenticated
  using (bucket_id = 'program-images' and (select public.is_trainer()))
  with check (bucket_id = 'program-images' and (select public.is_trainer()));

drop policy if exists "Trainer can delete program images" on storage.objects;
create policy "Trainer can delete program images" on storage.objects
  for delete to authenticated
  using (bucket_id = 'program-images' and (select public.is_trainer()));

commit;

notify pgrst, 'reload schema';
