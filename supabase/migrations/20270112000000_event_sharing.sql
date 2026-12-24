-- Sharing Explore events.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: Share, Copy link, Email, Send to a friend and Share to Story all
-- work, nothing is counted yet, "Post to my feed" says to run this file, and Admin > Analytics
-- says counting starts once it has.
--
--   event_shares     one row per share of an event, by method (native share sheet, copied link,
--                    email, sent to a friend, posted to the feed, story image), for the share
--                    counts in Admin > Analytics. Written and read only by the app's server
--                    (service role): no access for anon or signed-in members.
--   activity_events  also accepts the kind 'event': an event a member posted to their friends
--                    feed, with an optional note.
--
-- The public event preview page (/e/<id>) needs nothing here: the server reads that one event's
-- public fields with the service role. The anon role keeps no access to any table
-- (20270108000000_members_only.sql).

begin;

create table if not exists public.event_shares (
  id         bigint generated always as identity primary key,
  event_id   text not null check (event_id ~ '^(official-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  method     text not null check (method in ('native', 'copy', 'email', 'friend', 'feed', 'story')),
  user_id    uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists event_shares_created on public.event_shares (created_at);
create index if not exists event_shares_event on public.event_shares (event_id);

alter table public.event_shares enable row level security;
revoke all on table public.event_shares from anon, authenticated;
grant select, insert on table public.event_shares to service_role;

do $$
begin
  if to_regclass('public.activity_events') is not null then
    alter table public.activity_events drop constraint if exists activity_events_kind_check;
    alter table public.activity_events
      add constraint activity_events_kind_check
      check (kind in ('workout', 'run', 'challenge', 'badge', 'pr', 'event'));
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
