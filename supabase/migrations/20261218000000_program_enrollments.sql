-- Program enrollment and progress, saved per member so it survives refreshes, logging out and
-- switching devices. Paste this whole file into the Supabase SQL Editor and run it. Safe to run
-- more than once. Until it's run, the app keeps progress for the current session only.
--
--   program_enrollments   one row per member per program they've started
--     program_id             the app's program id (app/lib/programsData.js, e.g. "p1")
--     enrolled               false once they leave the program (the row keeps their history)
--     level                  enrolled level (Beginner / Intermediate / Advanced / Test-Ready)
--     agency_focus           Law Enforcement Prep only: Police / DPS Trooper / Border Patrol
--     current_week           the week they're on
--     current_day            the next day to do in that week
--     completed_days         { "<week>": [day, ...] }
--     completed_exercises    { "<week>:<day>": ["exercises:0", "warm-up:1", ...] }
--     started_at             when the current run through the program started
--     completed_at           when they finished it (null while in progress): drives the
--                            repeat / level-up prompt
--     has_completed_level    ever finished this program (keeps the "Completed" badge)
--     rounds_completed_at_level   repeats at the current level (drives the level-up offer)
--     client_updated_at      the app's clock at the change; an older save arriving late never
--                            overwrites a newer one (trigger below)
--
--   program_enrollment_counts()   enrolled members per program, for the program cards
--
-- Who can do what, enforced by the database: members read, add and change only their own rows.

begin;

create table if not exists public.program_enrollments (
  user_id uuid not null references auth.users (id) on delete cascade,
  program_id text not null check (program_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  enrolled boolean not null default true,
  level text check (level is null or char_length(level) between 1 and 40),
  agency_focus text check (agency_focus is null or agency_focus in ('Police', 'DPS Trooper', 'Border Patrol')),
  current_week integer not null default 1 check (current_week between 0 and 104),
  current_day integer not null default 1 check (current_day between 1 and 7),
  completed_days jsonb not null default '{}'::jsonb
    check (jsonb_typeof(completed_days) = 'object' and pg_column_size(completed_days) < 16384),
  completed_exercises jsonb not null default '{}'::jsonb
    check (jsonb_typeof(completed_exercises) = 'object' and pg_column_size(completed_exercises) < 65536),
  started_at timestamptz,
  completed_at timestamptz,
  has_completed_level boolean not null default false,
  rounds_completed_at_level integer not null default 0 check (rounds_completed_at_level between 0 and 100),
  client_updated_at bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, program_id)
);

-- Keep the newest save: if a save carries an older client_updated_at than the row already has
-- (e.g. a slow request from another device), leave the row as it is.
create or replace function public.program_enrollments_keep_newest()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.client_updated_at < old.client_updated_at then
    return old;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists program_enrollments_keep_newest on public.program_enrollments;
create trigger program_enrollments_keep_newest
  before update on public.program_enrollments
  for each row execute function public.program_enrollments_keep_newest();

alter table public.program_enrollments enable row level security;

drop policy if exists "program_enrollments_select_own" on public.program_enrollments;
create policy "program_enrollments_select_own" on public.program_enrollments
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "program_enrollments_insert_own" on public.program_enrollments;
create policy "program_enrollments_insert_own" on public.program_enrollments
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "program_enrollments_update_own" on public.program_enrollments;
create policy "program_enrollments_update_own" on public.program_enrollments
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update on public.program_enrollments to authenticated;

-- Enrolled members per program (counts only, no names), for everyone including signed-out visitors.
create or replace function public.program_enrollment_counts()
returns table (program_id text, enrolled bigint)
language sql stable security definer set search_path = ''
as $$
  select e.program_id, count(*)
  from public.program_enrollments e
  where e.enrolled
  group by e.program_id;
$$;

revoke execute on function public.program_enrollment_counts() from public;
grant execute on function public.program_enrollment_counts() to anon, authenticated;
revoke execute on function public.program_enrollments_keep_newest() from public, anon, authenticated;

commit;

-- Make the new table visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
