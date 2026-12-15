-- Explore > Races & Events: official events (HYROX, DEKA, Spartan, major marathons). Paste this
-- whole file into the Supabase SQL Editor and run it. Safe to run more than once. Until it's run,
-- Admin > Events shows what's in data/official-events.json but can't approve anything, and
-- members see no official events (nothing crashes).
--
--   official_events          one row per official event, separate from businesses' explore_events
--     name, event_type         event_type is an id from app/lib/eventTypes.js (e.g. "races")
--     city, country
--     starts_on, ends_on       dates (no times); it stops showing after ends_on
--     registration_url         the official registration page (https)
--     source_url               where the listing came from (https)
--     latitude, longitude      optional, for the distance filter
--     status                   'pending' (new, waiting for review), 'approved' (members see it),
--                              'rejected'
--     dedupe_key               name + start date + city, normalized; the same event can't be added
--                              twice (a rejected one stays rejected when the file is imported again)
--     reviewed_at, reviewed_by set when the status changes
--
-- Who can do what, enforced by the database:
--   read     anyone sees approved events that haven't ended; the admin (trainer) sees everything
--   add, change, delete   the admin only (the app imports data/official-events.json as the admin)

begin;

-- The admin (also created by the Shop and Explore events migrations; repeated so this file works
-- on its own). Keep in step with TRAINER_EMAILS in app/lib/trainerAccess.js.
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

-- "HYROX  Dallas!" + 2027-03-06 + "Dallas, TX" -> "hyrox dallas|2027-03-06|dallas tx". Keep in step
-- with officialEventKey() in app/lib/officialEvents.js.
create or replace function public.official_event_key(p_name text, p_starts_on date, p_city text)
returns text
language sql stable
as $$
  select lower(btrim(regexp_replace(coalesce(p_name, ''), '[^[:alnum:]]+', ' ', 'g')))
    || '|' || coalesce(to_char(p_starts_on, 'YYYY-MM-DD'), '')
    || '|' || lower(btrim(regexp_replace(coalesce(p_city, ''), '[^[:alnum:]]+', ' ', 'g')));
$$;

create table if not exists public.official_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 160),
  event_type text not null default 'races' check (event_type ~ '^[a-z0-9-]{1,40}$'),
  city text not null check (char_length(city) between 1 and 120),
  country text not null default '' check (char_length(country) <= 80),
  starts_on date not null,
  ends_on date not null,
  registration_url text not null check (registration_url ~ '^https://' and char_length(registration_url) <= 500),
  source_url text not null check (source_url ~ '^https://' and char_length(source_url) <= 500),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  dedupe_key text not null default '',
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create unique index if not exists official_events_dedupe_key on public.official_events (dedupe_key);
create index if not exists official_events_status_ends on public.official_events (status, ends_on);

-- Keeps dedupe_key in step with name/date/city and stamps reviews.
create or replace function public.official_events_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.dedupe_key := public.official_event_key(new.name, new.starts_on, new.city);
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      new.reviewed_at := now();
      new.reviewed_by := (select auth.uid());
    end if;
  elsif new.status is distinct from old.status then
    new.reviewed_at := now();
    new.reviewed_by := (select auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists official_events_stamp on public.official_events;
create trigger official_events_stamp
  before insert or update on public.official_events
  for each row execute function public.official_events_stamp();

alter table public.official_events enable row level security;
grant select on table public.official_events to anon, authenticated;
grant insert, update, delete on table public.official_events to authenticated;

drop policy if exists "Anyone sees approved official events" on public.official_events;
create policy "Anyone sees approved official events" on public.official_events
  for select to anon, authenticated
  -- A day of slack so an event still shows on its last day everywhere in the world.
  using (status = 'approved' and ends_on >= current_date - 1);

drop policy if exists "Admin sees all official events" on public.official_events;
create policy "Admin sees all official events" on public.official_events
  for select to authenticated
  using (public.is_trainer());

drop policy if exists "Admin adds official events" on public.official_events;
create policy "Admin adds official events" on public.official_events
  for insert to authenticated
  with check (public.is_trainer());

drop policy if exists "Admin changes official events" on public.official_events;
create policy "Admin changes official events" on public.official_events
  for update to authenticated
  using (public.is_trainer())
  with check (public.is_trainer());

drop policy if exists "Admin deletes official events" on public.official_events;
create policy "Admin deletes official events" on public.official_events
  for delete to authenticated
  using (public.is_trainer());

commit;

notify pgrst, 'reload schema';
