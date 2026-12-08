-- Pilates add-on, part 2: paid access from more than one store.
-- Paste this whole file into the Supabase SQL Editor and run it, after
-- 20261208000000_pilates_addon.sql. Safe to run more than once.
--
-- Access = free trial (pilates_subscriptions.trial_started_at, unchanged)
--       OR an active row in pilates_entitlements from any payment provider:
--            'stripe'      web purchases
--            'revenuecat'  Apple in-app purchases (and Google Play later), via RevenueCat
--
-- Nothing writes pilates_entitlements yet. When a provider is connected, its webhook (running on
-- the server with the service role key) calls record_pilates_entitlement(), and
-- get_pilates_access() picks it up with no other change. See app/lib/pilates/payments/.

begin;

create table if not exists public.pilates_entitlements (
  user_id                  uuid not null references auth.users (id) on delete cascade,
  provider                 text not null check (provider in ('stripe', 'revenuecat')),
  -- active        paid and renewing
  -- grace_period  a renewal payment failed but the store is still granting access while it retries
  -- canceled      won't renew; access continues until current_period_end
  -- expired       ended; no access
  status                   text not null check (status in ('active', 'grace_period', 'canceled', 'expired')),
  product_id               text,
  current_period_end       timestamptz,
  provider_customer_id     text,
  provider_subscription_id text,
  -- The newest provider event applied, so a late or retried webhook can't overwrite a newer state.
  last_event_id            text,
  last_event_at            timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.pilates_entitlements enable row level security;

drop policy if exists "Users can read their own Pilates entitlements" on public.pilates_entitlements;
create policy "Users can read their own Pilates entitlements"
  on public.pilates_entitlements for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.pilates_entitlements from anon, authenticated;
grant select on table public.pilates_entitlements to authenticated;

-- pilates_subscriptions now only holds the trial. These columns were never written (nothing had
-- permission to), and paid state lives in pilates_entitlements instead.
alter table public.pilates_subscriptions
  drop column if exists subscription_status,
  drop column if exists current_period_end,
  drop column if exists payment_provider,
  drop column if exists provider_customer_id,
  drop column if exists provider_subscription_id;

-- Does this entitlement row grant access right now?
create or replace function public.pilates_entitlement_is_live(p_status text, p_period_end timestamptz)
returns boolean
language sql stable set search_path = ''
as $$
  select case
    when p_status in ('active', 'grace_period') then p_period_end is null or p_period_end > now()
    when p_status = 'canceled' then p_period_end is not null and p_period_end > now()
    else false
  end;
$$;

-- The caller's access, as JSON:
--   status         'none' (never trialed) | 'trial' | 'trial_expired' | 'active' (paid)
--   has_access     true during the trial or while any provider's entitlement is live
--   paid_via       'stripe' | 'revenuecat' | null
--   trial_started_at, trial_ends_at, current_period_end, server_now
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

  select s.trial_started_at into v_trial_started
  from public.pilates_subscriptions s where s.user_id = v_uid;
  v_trial_ends := v_trial_started + public.pilates_trial_length();

  -- If more than one store is live (e.g. bought on web and on iPhone), report the one that lasts longest.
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

-- For payment webhooks only (service role). Creates or updates one user's entitlement from one
-- provider, ignoring any event older than the last one applied. Returns false if it was ignored.
create or replace function public.record_pilates_entitlement(
  p_user_id uuid,
  p_provider text,
  p_status text,
  p_current_period_end timestamptz,
  p_event_id text,
  p_event_at timestamptz,
  p_product_id text default null,
  p_provider_customer_id text default null,
  p_provider_subscription_id text default null
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_applied boolean;
begin
  insert into public.pilates_entitlements as e (
    user_id, provider, status, current_period_end, product_id,
    provider_customer_id, provider_subscription_id, last_event_id, last_event_at
  )
  values (
    p_user_id, p_provider, p_status, p_current_period_end, p_product_id,
    p_provider_customer_id, p_provider_subscription_id, p_event_id, p_event_at
  )
  on conflict (user_id, provider) do update
    set status                   = excluded.status,
        current_period_end       = excluded.current_period_end,
        product_id               = coalesce(excluded.product_id, e.product_id),
        provider_customer_id     = coalesce(excluded.provider_customer_id, e.provider_customer_id),
        provider_subscription_id = coalesce(excluded.provider_subscription_id, e.provider_subscription_id),
        last_event_id            = excluded.last_event_id,
        last_event_at            = excluded.last_event_at,
        updated_at               = now()
    where e.last_event_at is null or excluded.last_event_at >= e.last_event_at
  returning true into v_applied;

  return coalesce(v_applied, false);
end;
$$;

revoke execute on function public.pilates_entitlement_is_live(text, timestamptz) from public, anon, authenticated;
revoke execute on function public.get_pilates_access() from public, anon;
grant execute on function public.get_pilates_access() to authenticated;
revoke execute on function public.record_pilates_entitlement(uuid, text, text, timestamptz, text, timestamptz, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_pilates_entitlement(uuid, text, text, timestamptz, text, timestamptz, text, text, text)
  to service_role;

commit;
