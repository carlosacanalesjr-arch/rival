-- Adds an optional sex field to profiles, used by the Cardio Converter to pick male/female
-- ratios. Nullable and unconstrained-by-default on existing rows: athletes who signed up
-- before this column existed simply have sex = null until they set it in Settings, and the
-- converter shows both male and female target values side-by-side for them instead of
-- guessing. Run once in the Supabase SQL editor; safe to re-run (IF NOT EXISTS).
alter table profiles
  add column if not exists sex text check (sex is null or sex in ('male', 'female'));
