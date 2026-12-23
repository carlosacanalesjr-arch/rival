-- Safety Prep: Fitness Challenges, Agency Assessments and Academy Readiness badges.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: the Fitness Challenges run and take results, members see the starting
-- agencies with "standards coming soon", the badges use their default thresholds, and saving in
-- Admin > Safety Prep says to run this file.
--
--   challenge_templates  also accepts the key safety_prep (app/lib/safetyPrep.js):
--     agencies    each agency (federal, state, local department or fire service) and its
--                 assessments: events, passing standards by gender and age group or points
--                 tables, time limits, equipment, cadence, rest, scoring, pre-employment or
--                 academy graduation, the official source link and the date it was last verified
--     thresholds  the Academy Readiness badge thresholds
--     stepTest    the Step Test's cadence, step height, instructions and demo video link
--
-- Members' agencies, practice attempts and badges are stored in Redis like the rest of their
-- challenge data, so there's no new table.

begin;

do $$
begin
  if to_regclass('public.challenge_templates') is not null then
    alter table public.challenge_templates drop constraint if exists challenge_templates_key_check;
    alter table public.challenge_templates
      add constraint challenge_templates_key_check
      check (key in (
        'goal_sports', 'strength_competitive', 'deka_tests', 'hyrox_wall_balls', 'strength_max_tests',
        'challenge_pins', 'home_sport_map', 'challenge_tests', 'safety_prep'
      ));
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
