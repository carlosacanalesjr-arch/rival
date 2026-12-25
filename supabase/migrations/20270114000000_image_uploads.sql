-- Image uploads: every image bucket and its storage policies in one place, plus saving the
-- trainer's badge and category images to the database (they were saved in one browser only).
--
-- Safe to run more than once, and in any state: buckets and policies are created if missing and
-- put right if not. The app works without it (see "Without this migration" below).
--
-- Buckets (all upload limits are only ever RAISED here, never lowered: a bucket already at 10 MB
-- or more keeps its limit, and a bucket with no limit keeps none):
--   avatars           public   profile photos           members: own folder <user id>/
--   stories           private  24-hour stories           members: own folder <user id>/ (50 MB)
--   event-media       public   Explore event photos     admin + Event Host partners: own folder
--   shop-media        public   shop products, ads,      admin + partners with a feature: own folder;
--                              deals, partner logos       any partner can upload their logo
--   program-images    public   program, badge and        trainer (admin) only
--                              category images
--   pilates-media     public   Pilates images           trainer (admin) only
--   challenge-images  public   challenge builder images trainer (admin) only
--
-- Every bucket also allows HEIC/HEIF (iPhone photos). The app converts those to JPEG before
-- uploading, so this is only a backstop.
--
-- Storage policies, per bucket: upload, replace (update), delete and read your own files (the
-- trainer: every file in the trainer-only buckets). Public buckets serve their files to anyone by
-- URL whatever the policies say; the read policies are what upload-with-replace and delete need.
-- Added here (before: missing): avatars read own, stories replace own, event-media replace own,
-- shop-media logo uploads for any business partner (public.is_business_partner()).
--
-- New table:
--   public.site_images  badge artwork (badge-<id>) and program category backgrounds
--                       (category-bg:<slug>). Signed-in accounts can read (no anon access);
--                       only the trainer can add, change or remove. Files go in program-images
--                       under site/.
--
-- Without this migration: uploads keep working with the policies made by the earlier
-- migrations, and badge and category images stay saved in the trainer's browser as before.

begin;

-- ---- Buckets --------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  ('stories', 'stories', false, 52428800,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
          'video/mp4', 'video/quicktime', 'video/webm']),
  ('event-media', 'event-media', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  ('shop-media', 'shop-media', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  ('program-images', 'program-images', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif']),
  ('pilates-media', 'pilates-media', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif']),
  ('challenge-images', 'challenge-images', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif'])
on conflict (id) do update
  set public = excluded.public,
      -- Never lower a limit, and keep "no limit" as no limit.
      file_size_limit = case
        when storage.buckets.file_size_limit is null then null
        else greatest(storage.buckets.file_size_limit, excluded.file_size_limit)
      end,
      -- Add the types above to what's allowed; keep anything else already allowed, and keep
      -- "any type" (null) as any type.
      allowed_mime_types = case
        when storage.buckets.allowed_mime_types is null then null
        else array(
          select distinct t from unnest(storage.buckets.allowed_mime_types || excluded.allowed_mime_types) as t order by t
        )
      end;

-- ---- Who is a business partner (for logo uploads) -----------------------------------------
-- True for an account with a partner profile (an approved application), even when its Event Host
-- or Advertiser feature has ended. False until 20270113000000_business_partners.sql is run.
create or replace function public.is_business_partner()
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or to_regclass('public.business_profiles') is null then
    return false;
  end if;
  return exists (select 1 from public.business_profiles p where p.user_id = (select auth.uid()));
end;
$$;
revoke execute on function public.is_business_partner() from public, anon;
grant execute on function public.is_business_partner() to authenticated;

-- ---- Storage policies -----------------------------------------------------------------------
-- Same names as the migrations that first made them, so running this replaces rather than adds.
-- Policies that need public.is_trainer() / public.is_shop_seller() are made only if those exist.

-- avatars: own folder
drop policy if exists "avatars_objects_select_own" on storage.objects;
create policy "avatars_objects_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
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

-- stories: own folder (who can SEE a story is the stories migration's "stories_objects_select",
-- left as it is)
drop policy if exists "stories_objects_insert_own" on storage.objects;
create policy "stories_objects_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "stories_objects_update_own" on storage.objects;
create policy "stories_objects_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'stories' and owner_id = (select auth.uid())::text)
  with check (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "stories_objects_delete_own" on storage.objects;
create policy "stories_objects_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'stories' and owner_id = (select auth.uid())::text);

-- Trainer-only buckets, and the trainer's side of event-media and shop-media.
do $$
declare
  b text;
  label text;
begin
  if to_regprocedure('public.is_trainer()') is null then
    raise notice 'public.is_trainer() is missing: trainer image policies skipped';
    return;
  end if;
  foreach b in array array['program-images', 'pilates-media', 'challenge-images'] loop
    label := case b when 'program-images' then 'program images' when 'pilates-media' then 'Pilates media' else 'challenge images' end;
    execute format('drop policy if exists %I on storage.objects', 'Trainer can read ' || label);
    execute format('create policy %I on storage.objects for select to authenticated using (bucket_id = %L and (select public.is_trainer()))', 'Trainer can read ' || label, b);
    execute format('drop policy if exists %I on storage.objects', 'Trainer can upload ' || label);
    execute format('create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and (select public.is_trainer()))', 'Trainer can upload ' || label, b);
    execute format('drop policy if exists %I on storage.objects', 'Trainer can replace ' || label);
    execute format('create policy %I on storage.objects for update to authenticated using (bucket_id = %L and (select public.is_trainer())) with check (bucket_id = %L and (select public.is_trainer()))', 'Trainer can replace ' || label, b, b);
    execute format('drop policy if exists %I on storage.objects', 'Trainer can delete ' || label);
    execute format('create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and (select public.is_trainer()))', 'Trainer can delete ' || label, b);
  end loop;

  -- event-media: the poster's own files, or the admin's
  drop policy if exists "Owner or admin can read event media" on storage.objects;
  create policy "Owner or admin can read event media" on storage.objects for select to authenticated
    using (bucket_id = 'event-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));
  drop policy if exists "Owner or admin can replace event media" on storage.objects;
  create policy "Owner or admin can replace event media" on storage.objects for update to authenticated
    using (bucket_id = 'event-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())))
    with check (bucket_id = 'event-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));
  drop policy if exists "Owner or admin can delete event media" on storage.objects;
  create policy "Owner or admin can delete event media" on storage.objects for delete to authenticated
    using (bucket_id = 'event-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));

  -- shop-media: the seller's own files, or the admin's
  drop policy if exists "Owner or trainer can read shop media" on storage.objects;
  create policy "Owner or trainer can read shop media" on storage.objects for select to authenticated
    using (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));
  drop policy if exists "Owner or trainer can replace shop media" on storage.objects;
  create policy "Owner or trainer can replace shop media" on storage.objects for update to authenticated
    using (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())))
    with check (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));
  drop policy if exists "Owner or trainer can delete shop media" on storage.objects;
  create policy "Owner or trainer can delete shop media" on storage.objects for delete to authenticated
    using (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));
end;
$$;

-- Uploads to event-media and shop-media: the admin, or a partner with an active feature, into
-- their own folder; and any partner's logo (shop-media, own folder).
do $$
begin
  if to_regprocedure('public.is_shop_seller()') is null then
    raise notice 'public.is_shop_seller() is missing: event and shop upload policies skipped';
  else
    drop policy if exists "Posters can upload event media" on storage.objects;
    create policy "Posters can upload event media" on storage.objects for insert to authenticated
      with check (
        bucket_id = 'event-media'
        and (select public.is_shop_seller())
        and (storage.foldername(name))[1] = (select auth.uid())::text
      );
    drop policy if exists "Sellers can upload shop media" on storage.objects;
    create policy "Sellers can upload shop media" on storage.objects for insert to authenticated
      with check (
        bucket_id = 'shop-media'
        and (select public.is_shop_seller())
        and (storage.foldername(name))[1] = (select auth.uid())::text
      );
  end if;
end;
$$;

drop policy if exists "Partners can upload shop media" on storage.objects;
create policy "Partners can upload shop media" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-media'
    and (select public.is_business_partner())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ---- Badge and category images --------------------------------------------------------------
create table if not exists public.site_images (
  media_key          text primary key
                     check (media_key ~ '^(badge-[A-Za-z0-9_-]{1,80}|category-bg:[a-z0-9-]{1,60})$'),
  image_url          text not null check (char_length(image_url) <= 1000),
  image_original_url text check (image_original_url is null or char_length(image_original_url) <= 1000),
  image_crop         jsonb,
  updated_at         timestamptz not null default now()
);

alter table public.site_images enable row level security;
revoke all on table public.site_images from anon, authenticated;
grant select on table public.site_images to authenticated;
grant insert, update, delete on table public.site_images to authenticated;
grant all on table public.site_images to service_role;

drop policy if exists "Signed-in accounts can read site images" on public.site_images;
create policy "Signed-in accounts can read site images" on public.site_images
  for select to authenticated using (true);

do $$
begin
  if to_regprocedure('public.is_trainer()') is null then
    raise notice 'public.is_trainer() is missing: site_images stays read-only';
    return;
  end if;
  drop policy if exists "Trainer can add site images" on public.site_images;
  create policy "Trainer can add site images" on public.site_images
    for insert to authenticated with check ((select public.is_trainer()));
  drop policy if exists "Trainer can change site images" on public.site_images;
  create policy "Trainer can change site images" on public.site_images
    for update to authenticated using ((select public.is_trainer())) with check ((select public.is_trainer()));
  drop policy if exists "Trainer can delete site images" on public.site_images;
  create policy "Trainer can delete site images" on public.site_images
    for delete to authenticated using ((select public.is_trainer()));
end;
$$;

commit;

notify pgrst, 'reload schema';
