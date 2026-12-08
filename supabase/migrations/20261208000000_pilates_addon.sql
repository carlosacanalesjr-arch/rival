-- Pilates add-on: 7-day free trial (one per user, ever) and a place for a paid subscription.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once.
--
-- One row per user. The browser can read its own row but never writes it: the trial is started
-- by start_pilates_trial(), which stamps trial_started_at with the database's own clock and
-- refuses to stamp it twice. Access is worked out by get_pilates_access() with the database's
-- clock too, so changing the device clock doesn't extend a trial.
--
-- The subscription columns are for later. When real payments are connected, a payment webhook
-- running on the server with the service role key sets subscription_status / current_period_end
-- (see app/api/pilates/checkout/route.js). Nothing in the app writes them today.

create table if not exists public.pilates_subscriptions (
  user_id                  uuid primary key references auth.users (id) on delete cascade,
  trial_started_at         timestamptz,
  subscription_status      text not null default 'none'
                           check (subscription_status in ('none', 'active', 'past_due', 'canceled')),
  current_period_end       timestamptz,
  payment_provider         text,
  provider_customer_id     text,
  provider_subscription_id text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

alter table public.pilates_subscriptions enable row level security;

drop policy if exists "Users can read their own Pilates subscription" on public.pilates_subscriptions;
create policy "Users can read their own Pilates subscription"
  on public.pilates_subscriptions for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.pilates_subscriptions from anon, authenticated;
grant select on table public.pilates_subscriptions to authenticated;

-- Trial length. Keep in step with PILATES_PRICING.trialDays in app/lib/pilates/pilatesConfig.js.
create or replace function public.pilates_trial_length()
returns interval
language sql immutable set search_path = ''
as $$ select interval '7 days' $$;

-- The caller's access, as JSON:
--   status         'none' (never trialed) | 'trial' | 'trial_expired' | 'active' (paid)
--   has_access     true during the trial or an active subscription
--   trial_started_at, trial_ends_at, subscription_status, current_period_end, server_now
create or replace function public.get_pilates_access()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.pilates_subscriptions;
  v_trial_ends timestamptz;
  v_paid boolean;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;

  select * into v_row from public.pilates_subscriptions where user_id = v_uid;

  v_trial_ends := v_row.trial_started_at + public.pilates_trial_length();
  v_paid := coalesce(v_row.subscription_status = 'active'
                     and (v_row.current_period_end is null or v_row.current_period_end > now()), false);

  v_status := case
    when v_paid then 'active'
    when v_row.trial_started_at is null then 'none'
    when now() < v_trial_ends then 'trial'
    else 'trial_expired'
  end;

  return jsonb_build_object(
    'status', v_status,
    'has_access', v_status in ('active', 'trial'),
    'trial_started_at', v_row.trial_started_at,
    'trial_ends_at', v_trial_ends,
    'subscription_status', coalesce(v_row.subscription_status, 'none'),
    'current_period_end', v_row.current_period_end,
    'server_now', now()
  );
end;
$$;

-- Starts the caller's free trial. Only ever sets trial_started_at once per user: calling it again
-- (another tab, a second click, after the trial ended) changes nothing and just returns the
-- current access.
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

  insert into public.pilates_subscriptions (user_id, trial_started_at)
  values (v_uid, now())
  on conflict (user_id) do update
    set trial_started_at = now(), updated_at = now()
    where public.pilates_subscriptions.trial_started_at is null;

  return public.get_pilates_access();
end;
$$;

revoke execute on function public.pilates_trial_length() from public, anon;
revoke execute on function public.get_pilates_access() from public, anon;
revoke execute on function public.start_pilates_trial() from public, anon;
grant execute on function public.pilates_trial_length() to authenticated;
grant execute on function public.get_pilates_access() to authenticated;
grant execute on function public.start_pilates_trial() to authenticated;
