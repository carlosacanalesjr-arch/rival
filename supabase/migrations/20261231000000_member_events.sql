-- Event tapering: members' events (a meet or race they're training for) and the taper rules
-- the trainer sets in Admin > Taper. Paste this whole file into the Supabase SQL Editor and run it.
-- Safe to run more than once.
--
-- Until it's run the app still works: each member's events are kept on their own device (they
-- won't follow them to another phone), and the taper rules come from app/lib/taper/taperConfig.js
-- (Admin > Taper says to run this file before it can save changes).
--
--   member_events   one row per event: type, date, the program it's for, and the name, location and
--                   official link (filled in from Explore > "I'm competing"). Each member sees and
--                   changes only their own. At most 2 upcoming events per member.
--   taper_rules     the trainer's changes to the taper rules, one row per event type. Everyone can
--                   read them (the app adjusts workouts with them); only the trainer can change them.
--
-- The workouts themselves are never changed: the app works out each member's adjusted days from
-- their events and these rules when it shows them.

begin;

-- The admin (also created by earlier migrations; repeated so this file works on its own). Keep
-- in step with TRAINER_EMAILS in app/lib/trainerAccess.js.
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
revoke execute on function public.is_trainer() from public, anon;
grant execute on function public.is_trainer() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Members' events
-- ---------------------------------------------------------------------------------------------
create table if not exists public.member_events (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  program_id       text check (program_id is null or program_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  event_type       text not null
                   check (event_type in ('weightlifting', '5k', '10k', 'half_marathon', 'marathon', 'hyrox', 'deka', 'other')),
  event_date       date not null,
  name             text check (name is null or char_length(name) <= 120),
  location         text check (location is null or char_length(location) <= 200),
  link_url         text check (link_url is null or (char_length(link_url) <= 500 and link_url ~ '^https?://')),
  explore_event_id text check (explore_event_id is null or char_length(explore_event_id) <= 120),
  -- The optional AI note about the taper, and what it was written for (type, date, program), so a
  -- changed event asks for a new one.
  coach_note       text check (coach_note is null or char_length(coach_note) <= 1500),
  coach_note_key   text check (coach_note_key is null or char_length(coach_note_key) <= 300),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists member_events_user_idx on public.member_events (user_id, event_date);

-- Stamps the change time, keeps rows with their owner, and allows at most 2 upcoming events per
-- member (the app checks first and says so; this is the backstop). "Upcoming" here is today or
-- later; the app also counts an event during its recovery days.
create or replace function public.member_events_check()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  upcoming int;
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  if new.event_date >= current_date then
    select count(*) into upcoming
    from public.member_events e
    where e.user_id = new.user_id and e.event_date >= current_date and e.id <> new.id;
    if upcoming >= 2 then
      raise exception 'too_many_events' using errcode = 'P0001', hint = 'At most 2 upcoming events';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists check_row on public.member_events;
create trigger check_row before insert or update on public.member_events
  for each row execute function public.member_events_check();

alter table public.member_events enable row level security;
revoke all on table public.member_events from anon, authenticated;
grant select, insert, update, delete on table public.member_events to authenticated;

drop policy if exists "Members read their own events" on public.member_events;
create policy "Members read their own events" on public.member_events
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Members add their own events" on public.member_events;
create policy "Members add their own events" on public.member_events
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "Members change their own events" on public.member_events;
create policy "Members change their own events" on public.member_events
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Members remove their own events" on public.member_events;
create policy "Members remove their own events" on public.member_events
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------
-- Taper rules (Admin > Taper). `rules` is the same shape as DEFAULT_TAPER_RULES in
-- app/lib/taper/taperConfig.js; the app checks and clamps every value before using it.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.taper_rules (
  event_type text primary key
             check (event_type in ('weightlifting', '5k', '10k', 'half_marathon', 'marathon', 'hyrox', 'deka', 'other')),
  rules      jsonb not null check (jsonb_typeof(rules) = 'object' and pg_column_size(rules) < 4000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create or replace function public.taper_rules_touch()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

drop trigger if exists touch_row on public.taper_rules;
create trigger touch_row before insert or update on public.taper_rules
  for each row execute function public.taper_rules_touch();

alter table public.taper_rules enable row level security;
revoke all on table public.taper_rules from anon, authenticated;
grant select on table public.taper_rules to anon, authenticated;
grant insert, update, delete on table public.taper_rules to authenticated;

drop policy if exists "Anyone can read taper rules" on public.taper_rules;
create policy "Anyone can read taper rules" on public.taper_rules
  for select to anon, authenticated using (true);

drop policy if exists "Trainer can add" on public.taper_rules;
create policy "Trainer can add" on public.taper_rules
  for insert to authenticated with check ((select public.is_trainer()));

drop policy if exists "Trainer can change" on public.taper_rules;
create policy "Trainer can change" on public.taper_rules
  for update to authenticated
  using ((select public.is_trainer())) with check ((select public.is_trainer()));

drop policy if exists "Trainer can delete" on public.taper_rules;
create policy "Trainer can delete" on public.taper_rules
  for delete to authenticated using ((select public.is_trainer()));

commit;

notify pgrst, 'reload schema';
