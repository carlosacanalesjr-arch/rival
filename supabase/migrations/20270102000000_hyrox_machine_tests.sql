-- HYROX machine tests (app/lib/hyroxTests.js): Men / Women divisions and age groups.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
--
-- Until it's run the tests still work: gender comes from profiles.sex (added by
-- 20261222000000_cardio_converter.sql, repeated below so this file works on its own), and
-- without the birth-year table nobody has an age group yet (the Settings field stays hidden, and
-- leaderboards show "All ages" only).
--
--   profiles.sex          'male' / 'female': the member's division (Men / Women). Set in Settings.
--   member_birth_years    one row per member who gave a birth year, readable and writable only by
--                         that member. The server reads it as the member when they submit a result
--                         and stores only the age group (under 30, 30–39, 40–49, 50+) with it, so
--                         leaderboards never show anyone's birth year.
--
-- Everything else about the tests (codes, duplicate checks, results) lives in Redis like the other
-- challenges; nothing else to run.

begin;

alter table public.profiles
  add column if not exists sex text check (sex is null or sex in ('male', 'female'));

create table if not exists public.member_birth_years (
  user_id uuid primary key references auth.users (id) on delete cascade,
  birth_year smallint not null check (birth_year between 1900 and 2100),
  updated_at timestamptz not null default now()
);

alter table public.member_birth_years enable row level security;
revoke all on table public.member_birth_years from anon;
grant select, insert, update, delete on table public.member_birth_years to authenticated;

drop policy if exists "Members read their own birth year" on public.member_birth_years;
create policy "Members read their own birth year" on public.member_birth_years
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Members add their own birth year" on public.member_birth_years;
create policy "Members add their own birth year" on public.member_birth_years
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Members change their own birth year" on public.member_birth_years;
create policy "Members change their own birth year" on public.member_birth_years
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Members remove their own birth year" on public.member_birth_years;
create policy "Members remove their own birth year" on public.member_birth_years
  for delete to authenticated using (user_id = auth.uid());

create or replace function public.member_birth_years_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists member_birth_years_touch on public.member_birth_years;
create trigger member_birth_years_touch
  before update on public.member_birth_years
  for each row execute function public.member_birth_years_touch();

commit;

notify pgrst, 'reload schema';
