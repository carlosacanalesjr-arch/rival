-- Challenge disputes and judging: the "Disputes and judging" notification setting
-- (Settings → Notifications). Paste this whole file into the Supabase SQL Editor and run it. Safe to
-- run more than once. Needs 20261216000000_notification_preferences.sql first.
--
-- The disputes themselves (who disputed what, judges, votes, appeals) are stored with the rest of
-- the challenge data, not in this database, so this is the only SQL they need. Until it's run the
-- setting is hidden in Settings and every member gets dispute notifications.
--
--   notification_preferences.challenge_dispute_updates   true (the default): tell the member when
--     their result is under review, when they're picked to judge, and the outcome of a dispute
--     they're part of.

alter table public.notification_preferences
  add column if not exists challenge_dispute_updates boolean not null default true;

-- Make the new column visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
