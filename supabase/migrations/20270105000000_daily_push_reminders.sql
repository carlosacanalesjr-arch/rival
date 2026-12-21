-- Daily challenge push reminders (100 Push-Ups, Air Squats, Burpees – 100 Days).
--
-- Run in the Supabase SQL editor (or `supabase db push`). Until it's run the app keeps working:
-- the in-app pop-up still reminds members when they open the app; no push reminders are sent.
--
-- The app does the work (app/api/cron/daily-reminders): every hour it checks who hasn't hit
-- today's goal and sends the afternoon (3 PM Central) or evening (7 PM Central) web push, once
-- each, to members who turned notifications on and kept "Daily challenge reminders" on.
-- Device subscriptions are kept in the app's Redis store, so no tables are needed here.
--
-- Uses the same Vault secrets as the video retention job (20270103000000_deka_video_retention.sql):
--   app_url                 e.g. https://rival-teal.vercel.app (no trailing slash)
--   video_retention_secret  the same value as VIDEO_RETENTION_SECRET in Vercel
-- If they aren't set, the job runs and does nothing. Safe to run more than once.
--
-- Push also needs these Vercel environment variables (never in the code or repo), then a redeploy:
--   NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (e.g. mailto:you@yourdomain)
--   SUPABASE_SERVICE_ROLE_KEY (already set for video retention): needed to check each member's
--   "Daily challenge reminders" setting; without it no push is sent.
-- Make a key pair with: npx web-push generate-vapid-keys
-- Until they're set, the app hides the "Turn on" button and sends no push.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('daily-challenge-push-reminders')
where exists (select 1 from cron.job where jobname = 'daily-challenge-push-reminders');

select cron.schedule(
  'daily-challenge-push-reminders',
  '7 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url')
           || '/api/cron/daily-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'video_retention_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  where exists (select 1 from vault.decrypted_secrets where name = 'app_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'video_retention_secret');
  $$
);
