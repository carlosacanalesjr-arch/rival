-- Challenge analytics (/admin/analytics) and HYROX / DEKA goal challenges.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
-- Needs 20261219000000_challenge_join_agreements.sql and 20261217000000_strength_challenges.sql
-- (for public.is_trainer()) first.
--
-- HYROX Row / SkiErg and DEKA Bike challenges need no SQL: they're stored with the other
-- challenges. This file is only for analytics. Until it's run, the app works the same and the
-- analytics page shows everything it can from challenge data, with a note on the parts that need it
-- (members who left a challenge, and how often the program suggestion was shown).
--
--   challenge_join_agreements.source / program_id   where a join came from: 'program_suggestion'
--     (the "Want to compete while you train?" sheet in a program) and which program, or null.
--   challenge_suggestion_events   one row each time a member is shown that suggestion, taps
--     "Not now", or joins from it.
--   Admins (public.is_trainer()) can read both, for the analytics page. Members still only see and
--   add their own rows.

begin;

alter table public.challenge_join_agreements
  add column if not exists source text check (source is null or source in ('program_suggestion')),
  add column if not exists program_id text check (program_id is null or program_id ~ '^[A-Za-z0-9_-]{1,64}$');

create index if not exists challenge_join_agreements_agreed_at_idx
  on public.challenge_join_agreements (agreed_at);

drop policy if exists "Admins read all join agreements" on public.challenge_join_agreements;
create policy "Admins read all join agreements"
  on public.challenge_join_agreements for select
  to authenticated
  using (public.is_trainer());

create table if not exists public.challenge_suggestion_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  program_id text not null check (program_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  challenge_category text not null check (char_length(challenge_category) between 1 and 60),
  event text not null check (event in ('shown', 'dismissed', 'joined')),
  challenge_id text check (challenge_id is null or char_length(challenge_id) between 1 and 100),
  created_at timestamptz not null default now()
);

create index if not exists challenge_suggestion_events_created_at_idx
  on public.challenge_suggestion_events (created_at);

alter table public.challenge_suggestion_events enable row level security;

drop policy if exists "Members add their own suggestion events" on public.challenge_suggestion_events;
create policy "Members add their own suggestion events"
  on public.challenge_suggestion_events for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Admins read suggestion events" on public.challenge_suggestion_events;
create policy "Admins read suggestion events"
  on public.challenge_suggestion_events for select
  to authenticated
  using (public.is_trainer());

grant select, insert on public.challenge_suggestion_events to authenticated;

commit;

-- Make the new columns and table visible to the API right away.
notify pgrst, 'reload schema';
