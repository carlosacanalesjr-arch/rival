-- Cardio Converter — run this whole file once in the Supabase SQL editor.
-- There's no migrations/CLI setup in this repo yet, so this is a plain, idempotent-ish SQL
-- script rather than a tracked migration. Re-running it is safe except for the seed INSERT,
-- which will error on the unique (name, unit) constraint if the rows already exist — drop the
-- INSERT block (or add `on conflict (name, unit) do nothing`) on a second run.

-- ---------------------------------------------------------------------------
-- is_trainer() — mirrors app/lib/trainerAccess.js's hardcoded TRAINER_EMAILS allowlist, so
-- RLS can check "is this caller a trainer?" the same way the app's own JS does. This is a
-- real DB-side check (unlike the JS version, which only gates client-side UI/routes), using
-- the logged-in caller's JWT email. Keep this list in sync with trainerAccess.js by hand —
-- same duplicated-on-purpose convention the rest of the app already uses for trainer access.
-- ---------------------------------------------------------------------------
create or replace function is_trainer()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'email', '') in (
    'carlosa.canalesjr@gmail.com'
  );
$$;

-- ---------------------------------------------------------------------------
-- cardio_conversions
-- ---------------------------------------------------------------------------
create table if not exists cardio_conversions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null check (unit in ('meters', 'calories', 'reps')),
  -- Amount of this exercise/unit equal to 400m of running (the shared reference point every
  -- conversion routes through). Unisex default; male_amount/female_amount override it when
  -- the exercise has a real competitive M/F split (e.g. cal machines).
  amount numeric not null check (amount > 0),
  male_amount numeric check (male_amount is null or male_amount > 0),
  female_amount numeric check (female_amount is null or female_amount > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  -- A given exercise can have more than one convertible unit (e.g. Row by meters AND Row by
  -- calories), so the natural key is name+unit, not name alone.
  unique (name, unit)
);

alter table cardio_conversions enable row level security;

drop policy if exists "cardio_conversions_select_all" on cardio_conversions;
create policy "cardio_conversions_select_all"
  on cardio_conversions for select
  using (true);

drop policy if exists "cardio_conversions_trainers_write" on cardio_conversions;
create policy "cardio_conversions_trainers_write"
  on cardio_conversions for all
  using (is_trainer())
  with check (is_trainer());

-- ---------------------------------------------------------------------------
-- Seed data
-- ---------------------------------------------------------------------------
insert into cardio_conversions (name, unit, amount, male_amount, female_amount) values
  ('Run',                'meters',   400,  null, null),
  ('Treadmill',          'meters',   400,  null, null),
  ('Row',                'meters',   500,  null, null),
  ('Row',                'calories', 25,   25,   20),
  ('SkiErg',             'meters',   500,  null, null),
  ('SkiErg',             'calories', 25,   25,   20),
  ('BikeErg',            'meters',   1000, null, null),
  ('Echo Bike',          'calories', 20,   20,   15),
  ('Swim',               'meters',   100,  null, null),
  ('Jump Rope Singles',  'reps',     200,  null, null),
  ('Double Unders',      'reps',     100,  null, null),
  ('Burpees',            'reps',     30,   null, null);
