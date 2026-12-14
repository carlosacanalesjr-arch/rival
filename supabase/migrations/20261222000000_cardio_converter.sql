-- Cardio Converter: equivalent cardio pieces (Run, Row, SkiErg, BikeErg, Echo Bike, Swim, Jump
-- Rope, Double Unders, Burpees), all converted through "the same as 400 m of running".
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
-- Needs 20261217000000_strength_challenges.sql first (for public.is_trainer()).
--
-- Until it's run, the app works the same: the converter (the ⇄ icon and Swap buttons on a
-- program's training screen) stays hidden, Settings doesn't show the Sex field, and
-- /admin/cardio says to run this file.
--
--   cardio_conversions   one row per exercise + unit: how much of it equals 400 m of running
--                        (`amount`), with optional male/female amounts. Everyone signed in reads
--                        it; trainers (public.is_trainer(), the app_trainers list) edit it.
--   profiles.sex         optional 'male' / 'female', picks the male/female amounts. Members set
--                        it in Settings (or at signup); left empty, both are shown.
--
-- Note: this deliberately does NOT redefine public.is_trainer() (the original branch's script
-- did, with a hard-coded email list that would have replaced the app_trainers check).

begin;

create table if not exists public.cardio_conversions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  unit text not null check (unit in ('meters', 'calories', 'reps')),
  amount numeric not null check (amount > 0),
  male_amount numeric check (male_amount is null or male_amount > 0),
  female_amount numeric check (female_amount is null or female_amount > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (name, unit)
);

alter table public.cardio_conversions enable row level security;

drop policy if exists "cardio_conversions_select_all" on public.cardio_conversions;
create policy "cardio_conversions_select_all"
  on public.cardio_conversions for select
  to anon, authenticated
  using (true);

drop policy if exists "cardio_conversions_trainers_write" on public.cardio_conversions;
create policy "cardio_conversions_trainers_write"
  on public.cardio_conversions for all
  to authenticated
  using (public.is_trainer())
  with check (public.is_trainer());

grant select on public.cardio_conversions to anon, authenticated;
grant insert, update, delete on public.cardio_conversions to authenticated;

-- Starting ratios. Re-running never overwrites a trainer's edits.
insert into public.cardio_conversions (name, unit, amount, male_amount, female_amount) values
  ('Run',               'meters',   400,  null, null),
  ('Treadmill',         'meters',   400,  null, null),
  ('Row',               'meters',   500,  null, null),
  ('Row',               'calories', 25,   25,   20),
  ('SkiErg',            'meters',   500,  null, null),
  ('SkiErg',            'calories', 25,   25,   20),
  ('BikeErg',           'meters',   1000, null, null),
  ('Echo Bike',         'calories', 20,   20,   15),
  ('Swim',              'meters',   100,  null, null),
  ('Jump Rope Singles', 'reps',     200,  null, null),
  ('Double Unders',     'reps',     100,  null, null),
  ('Burpees',           'reps',     30,   null, null)
on conflict (name, unit) do nothing;

alter table public.profiles
  add column if not exists sex text check (sex is null or sex in ('male', 'female'));

commit;

notify pgrst, 'reload schema';
