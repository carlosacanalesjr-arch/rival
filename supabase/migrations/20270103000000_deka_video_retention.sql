-- DEKA sit-up tests + challenge video retention + admin storage usage.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: the DEKA movement standard can't be saved yet (it shows "coming
-- soon"), the "Video deletion notices" setting is hidden and stays on, /admin/storage says to run
-- this file, and no videos are deleted (nothing calls the retention job).
--
--   challenge_templates      also accepts the key 'deka_tests': the DEKA movement standard the admin
--                            writes on the challenge page (app/lib/dekaTests.js)
--   notification_preferences video_deletion_notices: the 7-day "your video will be deleted" notice
--   admin_storage_usage()    files and bytes per storage bucket and type, for /admin/storage
--                            (trainers only)
--   pg_cron job              calls the app's /api/cron/video-retention every hour
--                            (app/lib/server/videoRetentionStore.js)
--
-- Before the cron job can do anything, set these (the job just fails quietly until then):
--   1. In Vercel (Project > Settings > Environment Variables), then redeploy:
--        SUPABASE_SERVICE_ROLE_KEY   Supabase > Project Settings > API > service_role key
--        VIDEO_RETENTION_SECRET      any random string of 16+ characters
--   2. Here, in the SQL editor, two Vault secrets (the second one the same random string):
--        select vault.create_secret('https://<your-app-domain>', 'app_url');
--        select vault.create_secret('<the same random string>', 'video_retention_secret');

begin;

-- ---------------------------------------------------------------------------------------------
-- DEKA movement standard: one more template key
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.challenge_templates') is not null then
    alter table public.challenge_templates drop constraint if exists challenge_templates_key_check;
    alter table public.challenge_templates
      add constraint challenge_templates_key_check check (key in ('goal_sports', 'strength_competitive', 'deka_tests'));
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- "Video deletion notices" setting (on unless the member turns it off)
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.notification_preferences') is not null then
    alter table public.notification_preferences
      add column if not exists video_deletion_notices boolean not null default true;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Storage usage for /admin/storage: files and bytes per bucket and type. Trainers only (the
-- same is_trainer() check every admin table uses); it reads storage.objects, which members can't.
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_storage_usage()
returns table (bucket_id text, kind text, files bigint, bytes bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_trainer() then
    raise exception 'Only trainers can see storage usage' using errcode = '42501';
  end if;
  return query
    select o.bucket_id::text,
           case
             when coalesce(o.metadata->>'mimetype', '') like 'video/%' then 'video'
             when coalesce(o.metadata->>'mimetype', '') like 'image/%' then 'image'
             else 'other'
           end as kind,
           count(*)::bigint as files,
           coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint as bytes
      from storage.objects o
     group by 1, 2;
end;
$$;

revoke execute on function public.admin_storage_usage() from public, anon;
grant execute on function public.admin_storage_usage() to authenticated;

commit;

-- ---------------------------------------------------------------------------------------------
-- Hourly video retention job (pg_cron + pg_net -> the app). The app does the work: it knows when
-- each challenge's results became final, what's under dispute, and who wants the notice.
-- ---------------------------------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('challenge-video-retention')
where exists (select 1 from cron.job where jobname = 'challenge-video-retention');

select cron.schedule(
  'challenge-video-retention',
  '23 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url')
           || '/api/cron/video-retention',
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

notify pgrst, 'reload schema';
