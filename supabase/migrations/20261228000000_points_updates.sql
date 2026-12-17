-- Points celebration messages: the "Points updates" notification setting
-- (Settings → Notifications). Paste this whole file into the Supabase SQL Editor and run it. Safe to
-- run more than once. Needs 20261216000000_notification_preferences.sql first (if that table isn't
-- there yet, this does nothing: run it again afterwards).
--
-- The points messages themselves (the pop-up and the bell entries) are stored with the rest of the
-- points data, not in this database, so this is the only SQL they need. Until it's run the setting
-- is hidden in Settings and every member gets points updates in the bell.
--
--   notification_preferences.points_updates   true (the default): save each points award in the
--     notification bell.

do $$
begin
  if to_regclass('public.notification_preferences') is not null then
    alter table public.notification_preferences
      add column if not exists points_updates boolean not null default true;
  end if;
end $$;

-- Make the new column visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
