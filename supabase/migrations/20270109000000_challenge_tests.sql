-- Challenge formats + the new DEKA, HYROX, General and Olympic Weightlifting tests.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: every new test runs and takes results, their movement standards and
-- equipment show "coming soon", every format is on, and Olympic Weightlifting has no complexes
-- (saving any of those in Admin > Challenges says to run this file).
--
--   challenge_templates  also accepts the key challenge_tests (app/lib/testCatalog.js):
--     movements   the movement standard and equipment (men / women) the admin writes for each
--                 new test, shown before members record
--     formatsOff  formats the admin switched off, per movement (members already in one keep it)
--     complexes   Olympic Weightlifting complexes: a name, its movements and its rep maxes
--
-- The tests themselves (formats, limits, Sinclair coefficients, the competitive / personal rule)
-- live in the code (app/lib/testCatalog.js, app/lib/challengeRules.js), so no other change is needed.
-- Results are stored like every other challenge's (Redis), so there's no new table.

begin;

do $$
begin
  if to_regclass('public.challenge_templates') is not null then
    alter table public.challenge_templates drop constraint if exists challenge_templates_key_check;
    alter table public.challenge_templates
      add constraint challenge_templates_key_check
      check (key in (
        'goal_sports', 'strength_competitive', 'deka_tests', 'hyrox_wall_balls', 'strength_max_tests',
        'challenge_pins', 'home_sport_map', 'challenge_tests'
      ));
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
