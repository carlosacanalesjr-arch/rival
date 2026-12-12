-- Notification settings: which reminders each member gets (Settings → Notifications).
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
--
--   notification_preferences   one row per member who has changed a setting. No row means
--                              every reminder is on (the defaults below).
--     daily_challenge_reminder   a daily reminder during a challenge they joined, until they log
--                                or submit a result
--     challenge_join_reminder    the "starts soon" reminder 3 days before a Running week/month
--
-- Who can do what, enforced by the database: members read and change only their own row. The
-- app's server reads it as the member (their own token), so it sees the same row.

begin;

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  daily_challenge_reminder boolean not null default true,
  challenge_join_reminder boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;

drop policy if exists "notification_preferences_select_own" on public.notification_preferences;
create policy "notification_preferences_select_own" on public.notification_preferences
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "notification_preferences_insert_own" on public.notification_preferences;
create policy "notification_preferences_insert_own" on public.notification_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "notification_preferences_update_own" on public.notification_preferences;
create policy "notification_preferences_update_own" on public.notification_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update on public.notification_preferences to authenticated;

commit;

-- Make the new table visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
