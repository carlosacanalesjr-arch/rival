-- Guide videos, the Kairos Ready Test and HYROX simulations.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: no guide videos show, the Kairos Ready Test uses its five default
-- events with "scoring coming soon", the HYROX sims use their default format with no weights,
-- and saving any of them in /admin says to run this file. (Guide videos on agency assessments and
-- program days need no migration: they're saved with the assessment and the day.)
--
--   challenge_templates  also accepts the keys:
--     guide_videos   { videos: { "<challenge id>": "https://www.youtube.com/watch?v=…" } }:
--                    the optional YouTube guide video of each challenge (app/lib/guideVideos.js)
--     kairos_ready   the Kairos Ready Test: its events, each event's 0–100 scoring tables by
--                    gender and age group, the Bronze / Silver / Gold / Elite cutoffs, the
--                    retest gap (app/lib/readyTest.js)
--     hyrox_sims     the HYROX Full and Short simulations: runs, stations, distances and the
--                    weights per division (app/lib/hyroxSims.js)
--
-- Members' Ready Test results and simulation logs are stored in Redis like the rest of their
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
        'challenge_pins', 'home_sport_map', 'challenge_tests', 'safety_prep',
        'guide_videos', 'kairos_ready', 'hyrox_sims'
      ));
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
