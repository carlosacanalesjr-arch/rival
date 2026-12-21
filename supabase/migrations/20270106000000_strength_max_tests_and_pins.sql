-- Max Air Squats / Max Burpees movement standards + pinned challenges.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: the four new tests run and take results, their movement standard
-- shows "coming soon" (saving one says to run this file), and pins can't be saved yet (the
-- Challenges page orders by start date and members joined).
--
--   challenge_templates  also accepts two keys:
--     strength_max_tests  the movement standard the admin writes for Max Air Squats and Max
--                         Burpees (app/lib/strengthChallenges.js), shown before members record
--     challenge_pins      challenges pinned to the top of their section on the Challenges page
--                         and Home (app/lib/challengeLayout.js)
--
-- The tests themselves (titles, timers, rep limits) stay in the challenge templates
-- (Admin > Challenges > Templates, saved under strength_competitive), so no other change is needed.

begin;

do $$
begin
  if to_regclass('public.challenge_templates') is not null then
    alter table public.challenge_templates drop constraint if exists challenge_templates_key_check;
    alter table public.challenge_templates
      add constraint challenge_templates_key_check
      check (key in ('goal_sports', 'strength_competitive', 'deka_tests', 'hyrox_wall_balls', 'strength_max_tests', 'challenge_pins'));
  end if;
end $$;

commit;

notify pgrst, 'reload schema';
