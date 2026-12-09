-- Shop categories: which category chip a product appears under.
-- Paste this whole file into the Supabase SQL Editor and run it BEFORE the app update goes live
-- (the app reads this column). Safe to run more than once.
--
-- The category list itself, its labels and its launch switches live in the app
-- (SHOP_CATEGORIES in app/lib/shop/shopConfig.js), so adding a category later needs no SQL. The
-- database only checks that the value looks like a category id.
--
-- Existing products are put in "kairos-general".

begin;

alter table public.shop_products
  add column if not exists category text not null default 'kairos-general';

alter table public.shop_products drop constraint if exists shop_products_category_format;
alter table public.shop_products
  add constraint shop_products_category_format
  check (char_length(category) <= 40 and category ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

create index if not exists shop_products_category_active
  on public.shop_products (category, active, created_at desc);

commit;
