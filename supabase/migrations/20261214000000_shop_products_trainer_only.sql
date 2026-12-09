-- Shop products: trainer/admin accounts only.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
-- Run it after 20261212000000_shop_and_ads.sql (and again if you ever re-run that file, which
-- recreates the old business-account product rules).
--
-- Before: business accounts and trainers could add products; the account that added a product
--         (or a trainer) could edit or delete it.
-- After:  only trainers (public.app_trainers, via is_trainer()) can add, edit or delete products,
--         in every category. Business accounts can't insert or change product rows at all.
--
-- Unchanged: sponsored_ads (business accounts still add their own ad banners), the shop-media
-- image bucket (businesses still upload ad images), and Explore deals (a separate table).
-- Members still see active products; trainers see every product, hidden ones included.

begin;

-- Add: trainers only. owner_id stays the trainer who added it (codes for the product are checked
-- by that account).
drop policy if exists "Sellers can add their own" on public.shop_products;
drop policy if exists "Trainers can add products" on public.shop_products;
create policy "Trainers can add products" on public.shop_products
  for insert to authenticated
  with check ((select public.is_trainer()) and owner_id = (select auth.uid()));

-- Edit: trainers only (any product, whoever added it).
drop policy if exists "Owner or trainer can change" on public.shop_products;
drop policy if exists "Trainers can change products" on public.shop_products;
create policy "Trainers can change products" on public.shop_products
  for update to authenticated
  using ((select public.is_trainer()))
  with check ((select public.is_trainer()));

-- Remove: trainers only.
drop policy if exists "Owner or trainer can delete" on public.shop_products;
drop policy if exists "Trainers can delete products" on public.shop_products;
create policy "Trainers can delete products" on public.shop_products
  for delete to authenticated
  using ((select public.is_trainer()));

-- Read: members see active products; trainers see all. (Business accounts no longer see their old
-- hidden products: they can't manage them anymore.)
drop policy if exists "Members see active products" on public.shop_products;
create policy "Members see active products" on public.shop_products
  for select to authenticated
  using (active or (select public.is_trainer()));

commit;

-- Optional check afterwards: products a business account added before this change. Trainers can
-- still edit, hide or delete them in /shop/manage.
--   select id, business_name, name, active from public.shop_products p
--   where not exists (
--     select 1 from public.app_trainers t join auth.users u on lower(u.email) = t.email where u.id = p.owner_id
--   );
