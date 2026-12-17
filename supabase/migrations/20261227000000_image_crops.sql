-- Photo crop editor: keep each image's original file and its crop position, so an image that's
-- already uploaded can be re-cropped without uploading it again.
--
--   image_original_url  public URL of the original (a smaller copy of the file that was picked)
--   image_crop          the crop position: {"x": 0..1, "y": 0..1, "zoom": 1..4}, where x/y is the
--                       point of the original at the centre of the crop and zoom 1 is the largest
--                       crop that fits
--
-- Added to pilates_media (Pilates images), shop_products (Shop products) and sponsored_ads (ad
-- banners), each only if that table exists. image_url stays the cropped image the app shows.
-- Profile photos need nothing here: their original and crop are kept with the signed-in user.
--
-- The app works before this runs: images save and show as before, without the re-crop info.
-- Safe to run more than once. Row-level security on these tables is unchanged: the new columns
-- follow the same rules as image_url (and, like it, an original's URL must start with https://).

do $$
declare
  t text;
begin
  foreach t in array array['pilates_media', 'shop_products', 'sponsored_ads'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I add column if not exists image_original_url text', t);
      execute format('alter table public.%I add column if not exists image_crop jsonb', t);
      if not exists (select 1 from pg_constraint where conname = t || '_image_original_url_https') then
        execute format(
          'alter table public.%I add constraint %I check (image_original_url is null or image_original_url ~ %L)',
          t, t || '_image_original_url_https', '^https://'
        );
      end if;
      if not exists (select 1 from pg_constraint where conname = t || '_image_crop_is_object') then
        execute format(
          'alter table public.%I add constraint %I check (image_crop is null or jsonb_typeof(image_crop) = %L)',
          t, t || '_image_crop_is_object', 'object'
        );
      end if;
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
