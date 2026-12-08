-- Pilates add-on, part 4: a database-level launch switch.
-- Paste this whole file into the Supabase SQL Editor and run it, after the earlier Pilates files.
-- Safe to run more than once: it never changes the switch once it exists.
--
-- Until Pilates is launched, the database itself (not just the app) blocks members:
--   - start_pilates_trial() refuses to start a trial
--   - get_pilates_access() answers status 'not_launched', no access
--   - pilates_has_access() is false, so members read no class content or media
-- Trainers (app_trainers) are unaffected: they read and edit through is_trainer().
--
-- TO LAUNCH, run this one line in the SQL Editor:
--   update public.app_settings set value = 'true' where key = 'pilates_launched';
-- and set PILATES_LAUNCHED = true in app/lib/pilates/pilatesConfig.js. Either order works: if the
-- app is launched first, members see Coming Soon until this line runs.

begin;

create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
revoke all on table public.app_settings from anon, authenticated;

insert into public.app_settings (key, value) values ('pilates_launched', 'false')
on conflict (key) do nothing;

create or replace function public.pilates_is_launched()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select s.value = 'true'::jsonb from public.app_settings s where s.key = 'pilates_launched'), false);
$$;

-- Same as before, plus the launch check.
create or replace function public.pilates_has_access()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and public.pilates_is_launched() and (
    exists (
      select 1 from public.pilates_subscriptions s
      where s.user_id = (select auth.uid())
        and s.trial_started_at is not null
        and now() < s.trial_started_at + public.pilates_trial_length()
    )
    or exists (
      select 1 from public.pilates_entitlements e
      where e.user_id = (select auth.uid())
        and public.pilates_entitlement_is_live(e.status, e.current_period_end)
    )
  );
$$;

-- Same as before, plus status 'not_launched'.
create or replace function public.get_pilates_access()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trial_started timestamptz;
  v_trial_ends timestamptz;
  v_ent public.pilates_entitlements;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;

  if not public.pilates_is_launched() then
    return jsonb_build_object('status', 'not_launched', 'has_access', false, 'server_now', now());
  end if;

  select s.trial_started_at into v_trial_started
  from public.pilates_subscriptions s where s.user_id = v_uid;
  v_trial_ends := v_trial_started + public.pilates_trial_length();

  select * into v_ent
  from public.pilates_entitlements e
  where e.user_id = v_uid and public.pilates_entitlement_is_live(e.status, e.current_period_end)
  order by e.current_period_end desc nulls first
  limit 1;

  v_status := case
    when v_ent.user_id is not null then 'active'
    when v_trial_started is null then 'none'
    when now() < v_trial_ends then 'trial'
    else 'trial_expired'
  end;

  return jsonb_build_object(
    'status', v_status,
    'has_access', v_status in ('active', 'trial'),
    'paid_via', v_ent.provider,
    'trial_started_at', v_trial_started,
    'trial_ends_at', v_trial_ends,
    'current_period_end', v_ent.current_period_end,
    'server_now', now()
  );
end;
$$;

-- Same as before, but refuses before launch.
create or replace function public.start_pilates_trial()
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not public.pilates_is_launched() then
    raise exception 'Pilates has not launched yet' using errcode = '42501';
  end if;

  insert into public.pilates_subscriptions (user_id, trial_started_at)
  values (v_uid, now())
  on conflict (user_id) do update
    set trial_started_at = now(), updated_at = now()
    where public.pilates_subscriptions.trial_started_at is null;

  return public.get_pilates_access();
end;
$$;

revoke execute on function public.pilates_is_launched() from public, anon;
grant execute on function public.pilates_is_launched() to authenticated;

commit;
