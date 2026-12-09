-- Shop products, sponsored ad banners, and their images.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
--
-- NOTE: products are now trainer-only. This file still creates the original rules (business
-- accounts could add products), so if you re-run it, run 20261214000000_shop_products_trainer_only.sql
-- right after.
--
--   shop_products     products in the Shop tab (image, business, name, price, link)
--   sponsored_ads     the home-screen ad banner (image, headline, discount text, "Shop now" link)
--   storage: shop-media  the image files (public bucket; sellers upload into their own folder)
--
-- Who can do what, enforced by the database:
--   add      business accounts and trainers (is_shop_seller())
--   change   the account that added it, or a trainer
--   read     products: any signed-in member sees active ones, owners and trainers see all of theirs
--            ads: anyone sees active ones (the banner shows on the home screen)
--
-- Points and discount codes are not in Supabase: they live in Redis with the rest of the points
-- (app/lib/server/pointsWallet.js, app/lib/server/shopStore.js).

begin;

-- ---------------------------------------------------------------------------------------------
-- Trainers (already created by 20261210000000_pilates_content.sql; repeated so this file also
-- works on its own). Keep in step with TRAINER_EMAILS in app/lib/trainerAccess.js.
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

-- Business accounts (signed up through /signup/business, which sets accountType = 'business' the
-- same way the agreements check reads it) and trainers.
create or replace function public.is_shop_seller()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    public.is_trainer()
    or coalesce((select auth.jwt()) -> 'user_metadata' ->> 'accountType', '') = 'business'
  );
$$;

create or replace function public.shop_touch_row()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------------------------------
create table if not exists public.shop_products (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  business_name text not null check (char_length(business_name) between 1 and 80),
  name          text not null check (char_length(name) between 1 and 120),
  description   text check (description is null or char_length(description) <= 500),
  price_cents   int  not null check (price_cents between 1 and 10000000),
  image_url     text check (image_url is null or image_url ~ '^https://'),
  link_url      text check (link_url is null or link_url ~ '^https://'),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists shop_products_active_created on public.shop_products (active, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Ad banners. Image recommended 1200x400 (the app crops uploads to exactly that).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.sponsored_ads (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  business_name text not null check (char_length(business_name) between 1 and 80),
  image_url     text check (image_url is null or image_url ~ '^https://'),
  headline      text check (headline is null or char_length(headline) <= 80),
  discount_text text check (discount_text is null or char_length(discount_text) <= 40),
  link_url      text check (link_url is null or link_url ~ '^https://'),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists sponsored_ads_active_created on public.sponsored_ads (active, created_at desc);

do $$
declare
  t text;
begin
  foreach t in array array['shop_products', 'sponsored_ads'] loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop trigger if exists touch_row on public.%I', t);
    execute format('create trigger touch_row before update on public.%I
                    for each row execute function public.shop_touch_row()', t);

    execute format('drop policy if exists "Sellers can add their own" on public.%I', t);
    execute format('create policy "Sellers can add their own" on public.%I
                    for insert to authenticated
                    with check ((select public.is_shop_seller()) and owner_id = (select auth.uid()))', t);

    execute format('drop policy if exists "Owner or trainer can change" on public.%I', t);
    execute format('create policy "Owner or trainer can change" on public.%I
                    for update to authenticated
                    using ((owner_id = (select auth.uid()) and (select public.is_shop_seller())) or (select public.is_trainer()))
                    with check ((owner_id = (select auth.uid()) and (select public.is_shop_seller())) or (select public.is_trainer()))', t);

    execute format('drop policy if exists "Owner or trainer can delete" on public.%I', t);
    execute format('create policy "Owner or trainer can delete" on public.%I
                    for delete to authenticated
                    using (owner_id = (select auth.uid()) or (select public.is_trainer()))', t);

    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
  end loop;
end;
$$;

-- (The update policy's "with check" also stops an owner handing a row to another account.)

drop policy if exists "Members see active products" on public.shop_products;
create policy "Members see active products" on public.shop_products
  for select to authenticated
  using (active or owner_id = (select auth.uid()) or (select public.is_trainer()));

-- Signed-out visitors: active ads only (they can't run is_trainer(), so it gets its own policy).
drop policy if exists "Anyone sees active ads" on public.sponsored_ads;
create policy "Anyone sees active ads" on public.sponsored_ads
  for select to anon
  using (active);
grant select on table public.sponsored_ads to anon;

drop policy if exists "Members see active ads" on public.sponsored_ads;
create policy "Members see active ads" on public.sponsored_ads
  for select to authenticated
  using (active or owner_id = (select auth.uid()) or (select public.is_trainer()));

-- ---------------------------------------------------------------------------------------------
-- Image files. Public bucket so <img> tags load them directly. Sellers upload into a folder named
-- after their own user id; owners and trainers can replace or delete. No SVG (it can carry scripts).
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-media', 'shop-media', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Sellers can upload shop media" on storage.objects;
create policy "Sellers can upload shop media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'shop-media'
    and (select public.is_shop_seller())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Owner or trainer can read shop media" on storage.objects;
create policy "Owner or trainer can read shop media" on storage.objects
  for select to authenticated
  using (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));

drop policy if exists "Owner or trainer can replace shop media" on storage.objects;
create policy "Owner or trainer can replace shop media" on storage.objects
  for update to authenticated
  using (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())))
  with check (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));

drop policy if exists "Owner or trainer can delete shop media" on storage.objects;
create policy "Owner or trainer can delete shop media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'shop-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));

revoke execute on function public.is_trainer() from public, anon;
revoke execute on function public.is_shop_seller() from public, anon;
grant execute on function public.is_trainer() to authenticated;
grant execute on function public.is_shop_seller() to authenticated;

commit;
