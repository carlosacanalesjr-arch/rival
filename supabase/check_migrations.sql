-- Which migrations has this database already had? Read-only: paste into the Supabase SQL Editor
-- and run. Each row checks for something that migration creates; "missing" means run that file
-- (in the order listed). agreements.sql is a copy of 20261207000000_agreement_acceptances.sql:
-- run one or the other, never both.
select migration, case when applied then 'applied' else 'MISSING' end as status
from (values
  (1,  '20261203000000_stories.sql',                   to_regclass('public.stories') is not null),
  (2,  '20261207000000_agreement_acceptances.sql',     to_regclass('public.agreement_acceptances') is not null),
  (3,  '20261208000000_pilates_addon.sql',             to_regclass('public.pilates_subscriptions') is not null),
  (4,  '20261209000000_pilates_entitlements.sql',      to_regclass('public.pilates_entitlements') is not null),
  (5,  '20261210000000_pilates_content.sql',           to_regclass('public.pilates_class_content') is not null),
  (6,  '20261211000000_pilates_launch_gate.sql',       to_regprocedure('public.pilates_is_launched()') is not null),
  (7,  '20261212000000_shop_and_ads.sql',              to_regclass('public.sponsored_ads') is not null),
  (8,  '20261213000000_shop_categories.sql',           exists (select 1 from information_schema.columns
                                                         where table_schema = 'public' and table_name = 'shop_products' and column_name = 'category')),
  (9,  '20261214000000_shop_products_trainer_only.sql', exists (select 1 from pg_policies
                                                         where schemaname = 'public' and tablename = 'shop_products' and policyname = 'Trainers can add products')),
  (10, '20261215000000_profile_photos.sql',            exists (select 1 from information_schema.columns
                                                         where table_schema = 'public' and table_name = 'profiles' and column_name = 'avatar_path')),
  (11, '20261216000000_notification_preferences.sql',  to_regclass('public.notification_preferences') is not null),
  (12, '20261217000000_strength_challenges.sql',       to_regclass('public.strength_challenge_plans') is not null),
  (13, '20261218000000_program_enrollments.sql',       to_regclass('public.program_enrollments') is not null),
  (14, '20261219000000_challenge_join_agreements.sql', to_regclass('public.challenge_join_agreements') is not null),
  (15, '20261220000000_challenge_disputes.sql',         exists (select 1 from information_schema.columns
                                                         where table_schema = 'public' and table_name = 'notification_preferences' and column_name = 'challenge_dispute_updates')),
  (16, '20261221000000_challenge_analytics.sql',        to_regclass('public.challenge_suggestion_events') is not null),
  (17, '20261222000000_cardio_converter.sql',           to_regclass('public.cardio_conversions') is not null),
  (18, '20261223000000_explore_events.sql',             to_regclass('public.explore_events') is not null),
  (19, '20261224000000_official_events.sql',            to_regclass('public.official_events') is not null),
  (20, '20261225000000_access_codes.sql',               to_regclass('public.access_codes') is not null),
  (21, '20261226000000_program_sheet_sync.sql',         to_regclass('public.program_sheet_syncs') is not null),
  (22, '20261227000000_image_crops.sql',                exists (select 1 from information_schema.columns
                                                         where table_schema = 'public' and table_name = 'shop_products' and column_name = 'image_crop')),
  (23, '20261228000000_points_updates.sql',             exists (select 1 from information_schema.columns
                                                         where table_schema = 'public' and table_name = 'notification_preferences' and column_name = 'points_updates')),
  (24, '20261229000000_lift_analyses.sql',              to_regclass('public.lift_analyses') is not null),
  (25, '20261230000000_program_images.sql',             to_regclass('public.program_images') is not null),
  (26, '20261231000000_member_events.sql',              to_regclass('public.member_events') is not null),
  (27, '20270101000000_challenge_builder.sql',          to_regclass('public.custom_challenges') is not null),
  (28, '20270102000000_hyrox_machine_tests.sql',        to_regclass('public.member_birth_years') is not null),
  (29, '20270103000000_deka_video_retention.sql',       to_regprocedure('public.admin_storage_usage()') is not null),
  (30, '20270104000000_wall_balls_dead_ball.sql',       exists (select 1 from pg_constraint
                                                         where conname = 'challenge_templates_key_check'
                                                           and pg_get_constraintdef(oid) like '%hyrox_wall_balls%'))
) as m(n, migration, applied)
order by n;
