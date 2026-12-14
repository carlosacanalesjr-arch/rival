-- Explore > Races & Events, shared by everyone. Paste this whole file into the Supabase SQL
-- Editor and run it. Safe to run more than once. Until it's run, the app keeps working the old
-- way: events posted on a device are saved on that device only.
--
--   explore_events          one row per event
--     event_type              an id from app/lib/eventTypes.js (e.g. "races", "health")
--     title, description
--     starts_at, ends_at      when it runs; it stops showing once ends_at has passed
--     time_zone               the poster's time zone, so times show as the event's local time
--     venue                   venue or address (free text)
--     city                    city, state (from the location search)
--     latitude, longitude     the city's coordinates, for the distance filter (optional)
--     price_cents             0 = Free
--     host_name
--     link_url, link_label    where "Register" / "Learn more" goes (https only)
--     image_url               the event image (storage bucket event-media)
--     sponsored               paid promotion: shows "Sponsored". Only the admin can set it.
--     status                  'active', or 'removed' by the admin (moderation)
--   storage: event-media    the image files (public bucket; posters upload into their own folder)
--
-- Who can do what, enforced by the database:
--   post     business accounts and the admin (trainer) account
--   change   the account that posted it, or the admin; only the admin can set sponsored/status
--   delete   the account that posted it, or the admin
--   read     anyone, signed in or not, sees active events that haven't ended; posters and the
--            admin also see their own past and removed ones

begin;

-- Trainers and sellers (also created by the Shop migration; repeated so this file works on its
-- own). Keep in step with TRAINER_EMAILS in app/lib/trainerAccess.js.
create table if not exists public.app_trainers (
  email text primary key check (email = lower(email))
);
alter table public.app_trainers enable row level security;
revoke all on table public.app_trainers from anon, authenticated;

insert into public.app_trainers (email) values ('carlosa.canalesjr@gmail.com')
on conflict (email) do nothing;

create or replace function public.is_trainer()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.app_trainers t
    where t.email = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );
$$;

create or replace function public.is_shop_seller()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    public.is_trainer()
    or coalesce((select auth.jwt()) -> 'user_metadata' ->> 'accountType', '') = 'business'
  );
$$;

create table if not exists public.explore_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_type text not null check (event_type ~ '^[a-z0-9-]{1,40}$'),
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 4000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text check (time_zone is null or char_length(time_zone) <= 64),
  venue text not null default '' check (char_length(venue) <= 200),
  city text not null default '' check (char_length(city) <= 120),
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  price_cents integer not null default 0 check (price_cents between 0 and 10000000),
  host_name text not null check (char_length(host_name) between 1 and 120),
  link_url text not null check (link_url ~ '^https://' and char_length(link_url) <= 1000),
  link_label text not null default 'Register' check (link_label in ('Register', 'Learn more')),
  image_url text check (image_url is null or char_length(image_url) <= 1000),
  sponsored boolean not null default false,
  status text not null default 'active' check (status in ('active', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at >= starts_at)
);
create index if not exists explore_events_upcoming on public.explore_events (status, ends_at);
create index if not exists explore_events_owner on public.explore_events (owner_id, starts_at desc);

-- Only the admin decides "Sponsored" (paid promotion) and removes events. A poster's insert or
-- edit keeps whatever the admin set (new events start unsponsored and active).
create or replace function public.explore_events_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not public.is_trainer() then
    if tg_op = 'INSERT' then
      new.sponsored := false;
      new.status := 'active';
    else
      new.sponsored := old.sponsored;
      new.status := old.status;
      new.owner_id := old.owner_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists explore_events_guard on public.explore_events;
create trigger explore_events_guard
  before insert or update on public.explore_events
  for each row execute function public.explore_events_guard();

alter table public.explore_events enable row level security;

drop policy if exists "Anyone sees live events" on public.explore_events;
create policy "Anyone sees live events" on public.explore_events
  for select to anon
  using (status = 'active' and ends_at > now());

drop policy if exists "Members see live events and their own" on public.explore_events;
create policy "Members see live events and their own" on public.explore_events
  for select to authenticated
  using ((status = 'active' and ends_at > now()) or owner_id = (select auth.uid()) or (select public.is_trainer()));

drop policy if exists "Businesses and admin post events" on public.explore_events;
create policy "Businesses and admin post events" on public.explore_events
  for insert to authenticated
  with check ((select public.is_shop_seller()) and owner_id = (select auth.uid()));

drop policy if exists "Poster or admin changes events" on public.explore_events;
create policy "Poster or admin changes events" on public.explore_events
  for update to authenticated
  using ((owner_id = (select auth.uid()) and (select public.is_shop_seller())) or (select public.is_trainer()))
  with check ((owner_id = (select auth.uid()) and (select public.is_shop_seller())) or (select public.is_trainer()));

drop policy if exists "Poster or admin deletes events" on public.explore_events;
create policy "Poster or admin deletes events" on public.explore_events
  for delete to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_trainer()));

revoke all on table public.explore_events from anon, authenticated;
grant select on table public.explore_events to anon;
grant select, insert, update, delete on table public.explore_events to authenticated;

-- Image files. Public bucket so <img> tags load them directly. Posters upload into a folder named
-- after their own user id. No SVG (it can carry scripts).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-media', 'event-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Posters can upload event media" on storage.objects;
create policy "Posters can upload event media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'event-media'
    and (select public.is_shop_seller())
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Owner or admin can read event media" on storage.objects;
create policy "Owner or admin can read event media" on storage.objects
  for select to authenticated
  using (bucket_id = 'event-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));

drop policy if exists "Owner or admin can delete event media" on storage.objects;
create policy "Owner or admin can delete event media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'event-media' and (owner_id = (select auth.uid())::text or (select public.is_trainer())));

revoke execute on function public.is_trainer() from public, anon;
revoke execute on function public.is_shop_seller() from public, anon;
revoke execute on function public.explore_events_guard() from public, anon, authenticated;
grant execute on function public.is_trainer() to authenticated;
grant execute on function public.is_shop_seller() to authenticated;

commit;

-- Make the new table visible to the API right away (avoids a stale schema cache).
notify pgrst, 'reload schema';
