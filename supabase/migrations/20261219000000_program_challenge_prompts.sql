-- Connects programs to challenges, per member. Paste this whole file into the Supabase SQL Editor
-- and run it. Safe to run more than once. Until it's run, the app remembers "Not now" on the
-- current device only, and the daily reminder can't see program workouts (nothing breaks).
--
--   program_challenge_prompts   one row per member per program
--     program_id              the app's program id (app/lib/programsData.js, e.g. "p9")
--     suggestion_dismissals   times they tapped "Not now" on "Want to compete while you train?";
--                             at 2 it stops showing for this program
--     last_workout_on         the last day (Central) they checked off a workout in this program
--     last_workout_at         when they did; the daily reminder waits an hour after it, so the
--                             in-app "Log this run?" prompt gets the first chance
--
-- Who can do what, enforced by the database: members read, add and change only their own rows.

begin;

create table if not exists public.program_challenge_prompts (
  user_id uuid not null references auth.users (id) on delete cascade,
  program_id text not null check (program_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  suggestion_dismissals integer not null default 0 check (suggestion_dismissals between 0 and 10),
  last_workout_on date,
  last_workout_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, program_id)
);

alter table public.program_challenge_prompts enable row level security;

drop policy if exists "program_challenge_prompts_select_own" on public.program_challenge_prompts;
create policy "program_challenge_prompts_select_own" on public.program_challenge_prompts
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "program_challenge_prompts_insert_own" on public.program_challenge_prompts;
create policy "program_challenge_prompts_insert_own" on public.program_challenge_prompts
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "program_challenge_prompts_update_own" on public.program_challenge_prompts;
create policy "program_challenge_prompts_update_own" on public.program_challenge_prompts
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update on public.program_challenge_prompts to authenticated;

commit;

-- Make the new table visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
