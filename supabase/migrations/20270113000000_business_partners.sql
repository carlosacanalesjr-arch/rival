-- Business accounts and event hosting (Kairos partners). No payments yet.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: Explore shows events and ads as before, "Suggest an event" and
-- "Become a Kairos partner" say they're on the way, and Admin > Partners says to run this file.
--
-- What it changes
--   Posting is now by admin approval. Before, any account whose own sign-up details said
--   accountType = 'business' could post Explore events and ad banners straight to members (and
--   members can change that detail on their own account). Now:
--     * only the admin posts Explore events and ad banners directly;
--     * partners the admin approved, with an active feature (Event Host / Advertiser) and its end
--       date not passed, submit events, ads and deals through the app's server, and each one
--       waits in the admin's approval queue before members see it;
--     * public.is_shop_seller() (image uploads) means the admin or a partner with an active
--       feature, no longer the account-type detail.
--   Ads and deals from an Advertiser whose feature has ended stop showing on their own.
--
-- New tables (the app's server reads and writes them with the service role; members have no
-- direct access):
--   event_suggestions      "Suggest an event" from members, for the admin only. Never public.
--   business_applications  "Become a Kairos partner" applications and the admin's decision
--   business_profiles      the partner's public profile (logo, name, about, website, city)
--   business_features      Event Host / Advertiser per partner, with an end date
--   explore_deals          Explore deals from Advertisers (before: saved on one device only)
--   event_view_counts      views of an Explore event per day (in the app and from shared links)
--   app_settings           plan prices for later (Admin > Partners > Plans), key 'business_plans'.
--                          Already made by 20261211000000_pilates_launch_gate.sql; created here
--                          only if that one hasn't run.
--
-- Changed tables:
--   explore_events         statuses 'pending' (waiting for approval) and 'rejected'; review_note,
--                          price_info, event_format, host_business_id ("Hosted by")
--   sponsored_ads          review_status (pending / approved / rejected) and review_note.
--                          Existing ads stay approved.
--   agreement_acceptances  document 'sponsor' (the Business & Sponsor Agreement) and source
--                          'application'

begin;

-- ---------------------------------------------------------------------------------------------
-- Partner features
-- ---------------------------------------------------------------------------------------------
create table if not exists public.business_features (
  user_id    uuid not null references auth.users (id) on delete cascade,
  feature    text not null check (feature in ('event_host', 'advertiser')),
  ends_on    date,  -- last day it works; null = no end date
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, feature)
);

-- Whether an account has a feature today (UTC date). Used by storage and read policies.
create or replace function public.account_has_feature(p_user_id uuid, p_feature text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.business_features f
    where f.user_id = p_user_id and f.feature = p_feature
      and (f.ends_on is null or f.ends_on >= (now() at time zone 'utc')::date)
  );
$$;

create or replace function public.has_business_feature(p_feature text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and public.account_has_feature((select auth.uid()), p_feature);
$$;

-- The admin, or a partner with an active feature (image uploads to shop-media / event-media).
create or replace function public.is_shop_seller()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    public.is_trainer()
    or public.has_business_feature('event_host')
    or public.has_business_feature('advertiser')
  );
$$;

-- Whether an account is the admin (its email is in app_trainers).
create or replace function public.account_is_trainer(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u join public.app_trainers t on t.email = lower(u.email)
    where u.id = p_user_id
  );
$$;

-- ---------------------------------------------------------------------------------------------
-- Applications, profiles, suggestions, deals, views, settings
-- ---------------------------------------------------------------------------------------------
create table if not exists public.business_applications (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  business_name     text not null check (char_length(business_name) between 1 and 120),
  contact_name      text not null check (char_length(contact_name) between 1 and 120),
  email             text not null check (char_length(email) between 3 and 200),
  phone             text not null default '' check (char_length(phone) <= 40),
  website           text not null default '' check (char_length(website) <= 300),
  city              text not null default '' check (char_length(city) <= 120),
  business_type     text not null check (char_length(business_type) between 1 and 60),
  wants_event_host  boolean not null default false,
  wants_advertiser  boolean not null default false,
  description       text not null default '' check (char_length(description) <= 1000),
  agreement_version text not null check (char_length(agreement_version) between 1 and 32),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  admin_note        text not null default '' check (char_length(admin_note) <= 1000),
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now(),
  check (wants_event_host or wants_advertiser)
);
create index if not exists business_applications_user on public.business_applications (user_id, created_at desc);
create index if not exists business_applications_status on public.business_applications (status, created_at);
create unique index if not exists business_applications_one_pending
  on public.business_applications (user_id) where status = 'pending';

create table if not exists public.business_profiles (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  business_name text not null check (char_length(business_name) between 1 and 120),
  logo_url      text check (logo_url is null or (logo_url ~ '^https://' and char_length(logo_url) <= 1000)),
  about         text not null default '' check (char_length(about) <= 2000),
  website       text not null default '' check (char_length(website) <= 300),
  city          text not null default '' check (char_length(city) <= 120),
  business_type text not null default '' check (char_length(business_type) <= 60),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.event_suggestions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users (id) on delete set null,
  name       text not null check (char_length(name) between 1 and 120),
  starts_on  date not null,
  location   text not null check (char_length(location) between 1 and 160),
  link_url   text check (link_url is null or (link_url ~ '^https?://' and char_length(link_url) <= 1000)),
  status     text not null default 'new' check (status in ('new', 'added', 'dismissed')),
  created_at timestamptz not null default now()
);
create index if not exists event_suggestions_status on public.event_suggestions (status, created_at desc);
create index if not exists event_suggestions_user on public.event_suggestions (user_id, created_at desc);

create table if not exists public.explore_deals (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users (id) on delete cascade,
  business_name text not null check (char_length(business_name) between 1 and 120),
  title         text not null check (char_length(title) between 1 and 120),
  description   text not null default '' check (char_length(description) <= 1000),
  discount      text not null check (char_length(discount) between 1 and 60),
  category      text not null check (char_length(category) between 1 and 60),
  location      text not null default '' check (char_length(location) <= 120),
  expires_on    date not null,
  promo_code    text check (promo_code is null or char_length(promo_code) <= 40),
  link_url      text check (link_url is null or (link_url ~ '^https://' and char_length(link_url) <= 1000)),
  image_url     text check (image_url is null or (image_url ~ '^https://' and char_length(image_url) <= 1000)),
  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected')),
  review_note   text not null default '' check (char_length(review_note) <= 1000),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists explore_deals_live on public.explore_deals (review_status, active, expires_on);
create index if not exists explore_deals_owner on public.explore_deals (owner_id, created_at desc);

create table if not exists public.event_view_counts (
  event_id  text not null check (char_length(event_id) <= 60),
  viewed_on date not null,
  source    text not null check (source in ('app', 'link')),
  views     integer not null default 0 check (views >= 0),
  primary key (event_id, viewed_on, source)
);

-- One view (the app's server dedupes by viewer per day before calling this).
create or replace function public.bump_event_view(p_event_id text, p_source text)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.event_view_counts (event_id, viewed_on, source, views)
  values (p_event_id, (now() at time zone 'utc')::date, p_source, 1)
  on conflict (event_id, viewed_on, source) do update set views = public.event_view_counts.views + 1;
$$;

create table if not exists public.app_settings (
  key        text primary key check (char_length(key) <= 60),
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

do $$
declare
  t text;
begin
  foreach t in array array['business_features', 'business_applications', 'business_profiles',
                           'event_suggestions', 'explore_deals', 'event_view_counts', 'app_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Explore events: approval queue
-- ---------------------------------------------------------------------------------------------
alter table public.explore_events drop constraint if exists explore_events_status_check;
alter table public.explore_events
  add constraint explore_events_status_check check (status in ('active', 'removed', 'pending', 'rejected'));
alter table public.explore_events add column if not exists review_note text not null default ''
  check (char_length(review_note) <= 1000);
alter table public.explore_events add column if not exists price_info text not null default ''
  check (char_length(price_info) <= 120);
alter table public.explore_events add column if not exists event_format text
  check (event_format is null or event_format in ('competition', 'race', 'fitness'));
alter table public.explore_events add column if not exists host_business_id uuid
  references auth.users (id) on delete set null;
create index if not exists explore_events_status_created on public.explore_events (status, created_at);

-- The app's server (service role) sets status itself (pending on submit, active on approval).
-- It is told apart by its database role (not invoker-security, so current_user is the caller's
-- role), which needs nothing from the auth schema.
create or replace function public.explore_events_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'service_role' then
    new.updated_at := now();
    return new;
  end if;
  if not public.is_trainer() then
    if tg_op = 'INSERT' then
      new.sponsored := false;
      new.status := 'pending';
      new.host_business_id := null;
    else
      new.sponsored := old.sponsored;
      new.status := old.status;
      new.owner_id := old.owner_id;
      new.host_business_id := old.host_business_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Only the admin posts or changes events directly. Partners go through the server.
drop policy if exists "Businesses and admin post events" on public.explore_events;
drop policy if exists "Admin posts events" on public.explore_events;
create policy "Admin posts events" on public.explore_events
  for insert to authenticated
  with check ((select public.is_trainer()) and owner_id = (select auth.uid()));

drop policy if exists "Poster or admin changes events" on public.explore_events;
drop policy if exists "Admin changes events" on public.explore_events;
create policy "Admin changes events" on public.explore_events
  for update to authenticated
  using ((select public.is_trainer()))
  with check ((select public.is_trainer()));

grant select, insert, update, delete on table public.explore_events to service_role;

-- ---------------------------------------------------------------------------------------------
-- Ad banners: approval queue
-- ---------------------------------------------------------------------------------------------
alter table public.sponsored_ads add column if not exists review_status text not null default 'approved'
  check (review_status in ('pending', 'approved', 'rejected'));
alter table public.sponsored_ads add column if not exists review_note text not null default ''
  check (char_length(review_note) <= 1000);

drop policy if exists "Sellers can add their own" on public.sponsored_ads;
drop policy if exists "Admin adds ads" on public.sponsored_ads;
create policy "Admin adds ads" on public.sponsored_ads
  for insert to authenticated
  with check ((select public.is_trainer()) and owner_id = (select auth.uid()));

drop policy if exists "Owner or trainer can change" on public.sponsored_ads;
drop policy if exists "Admin changes ads" on public.sponsored_ads;
create policy "Admin changes ads" on public.sponsored_ads
  for update to authenticated
  using ((select public.is_trainer()))
  with check ((select public.is_trainer()));

-- Members: approved, switched on, and from the admin or an Advertiser whose feature hasn't ended.
drop policy if exists "Members see active ads" on public.sponsored_ads;
create policy "Members see active ads" on public.sponsored_ads
  for select to authenticated
  using (
    (active and review_status = 'approved'
      and (public.account_is_trainer(owner_id) or public.account_has_feature(owner_id, 'advertiser')))
    or owner_id = (select auth.uid())
    or (select public.is_trainer())
  );

grant select, insert, update, delete on table public.sponsored_ads to service_role;

-- ---------------------------------------------------------------------------------------------
-- Agreement acceptances: the Business & Sponsor Agreement
-- ---------------------------------------------------------------------------------------------
alter table public.agreement_acceptances drop constraint if exists agreement_acceptances_document_check;
alter table public.agreement_acceptances
  add constraint agreement_acceptances_document_check
  check (document in ('terms', 'guidelines', 'waiver', 'business', 'sponsor'));
alter table public.agreement_acceptances drop constraint if exists agreement_acceptances_source_check;
alter table public.agreement_acceptances
  add constraint agreement_acceptances_source_check
  check (source in ('signup', 'reaccept', 'application'));
grant select, insert on table public.agreement_acceptances to service_role;

-- ---------------------------------------------------------------------------------------------
-- Functions: who may run them
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.account_has_feature(uuid, text) from public, anon;
revoke execute on function public.has_business_feature(text) from public, anon;
revoke execute on function public.account_is_trainer(uuid) from public, anon;
revoke execute on function public.is_shop_seller() from public, anon;
revoke execute on function public.bump_event_view(text, text) from public, anon, authenticated;
grant execute on function public.account_has_feature(uuid, text) to authenticated, service_role;
grant execute on function public.has_business_feature(text) to authenticated, service_role;
grant execute on function public.account_is_trainer(uuid) to authenticated, service_role;
grant execute on function public.is_shop_seller() to authenticated;
grant execute on function public.bump_event_view(text, text) to service_role;

notify pgrst, 'reload schema';

commit;
