-- HYROX Wall Balls + DEKA Dead Ball Over the Shoulder (app/lib/hyroxWallBalls.js, app/lib/dekaTests.js).
--
-- The challenges themselves are made in code every month, and results live with every other
-- challenge's (Redis), so the only database change is letting Admin > Challenges > Templates save
-- the Wall Ball settings (each division's ball weights and target heights, and the movement
-- standard) under a new challenge_templates key, "hyrox_wall_balls". The Dead Ball settings (ball
-- weights, movement standard) go in the existing "deka_tests" key.
--
-- Safe to run more than once. Before it's run, the Wall Ball weights and targets show as "Coming
-- soon" and saving them explains that this file needs running; nothing else is affected.

begin;

do $$
begin
  if to_regclass('public.challenge_templates') is not null then
    alter table public.challenge_templates drop constraint if exists challenge_templates_key_check;
    alter table public.challenge_templates
      add constraint challenge_templates_key_check
      check (key in ('goal_sports', 'strength_competitive', 'deka_tests', 'hyrox_wall_balls'));
  end if;
end $$;

commit;

notify pgrst, 'reload schema';
