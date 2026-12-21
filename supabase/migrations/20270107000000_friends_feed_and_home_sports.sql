-- Friends feed (follows, privacy, activity, 🔥 reactions, comments) + Home challenges by sport.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run more than once. Until it's
-- run the app keeps working: Home shows "Friends are on the way" where the feed goes, nothing is
-- recorded for the feed, and the sport-to-category mapping uses the defaults in
-- app/lib/homeSports.js (saving a change in Admin > Challenges says to run this file).
--
--   challenge_templates  also accepts the key home_sport_map: which challenge categories Home shows
--                        for each sport (Admin > Challenges > Home by sport)
--   social_settings      each member's privacy (public / friends / private), which kinds of
--                        activity they share, and nothing else
--   follows              who follows whom; "pending" until a Friends-only account approves it
--                        (public accounts are followed straight away, private ones share nothing)
--   activity_events      the feed: finished workouts and program weeks, logged runs/sessions,
--                        challenge finishes and placements, badges and personal bests
--   activity_reactions   one 🔥 per member per activity
--   activity_comments    comments on an activity
--   user_blocks          the block list (already made by 20261203000000_stories.sql; repeated
--                        here so this file works on its own)
--
-- Every table is read and written only by the app's server routes (app/api/social/*, with the
-- service role), which apply privacy, share settings and blocks. Members' browsers get no direct
-- access (row level security on, no policies). Reports go to the existing reports queue.

begin;

-- Home by sport (app/lib/homeSports.js)
do $$
begin
  if to_regclass('public.challenge_templates') is not null then
    alter table public.challenge_templates drop constraint if exists challenge_templates_key_check;
    alter table public.challenge_templates
      add constraint challenge_templates_key_check
      check (key in ('goal_sports', 'strength_competitive', 'deka_tests', 'hyrox_wall_balls', 'strength_max_tests', 'challenge_pins', 'home_sport_map'));
  end if;
end $$;

create table if not exists public.social_settings (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  privacy          text not null default 'friends' check (privacy in ('public', 'friends', 'private')),
  share_workouts   boolean not null default true,
  share_runs       boolean not null default true,
  share_challenges boolean not null default true,
  share_badges     boolean not null default true,
  share_prs        boolean not null default true,
  updated_at       timestamptz not null default now()
);

create table if not exists public.follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  followee_id uuid not null references auth.users (id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists follows_followee_idx on public.follows (followee_id, status);

create table if not exists public.activity_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('workout', 'run', 'challenge', 'badge', 'pr')),
  title      text not null check (char_length(title) between 1 and 200),
  detail     text check (detail is null or char_length(detail) <= 300),
  -- What it's about (e.g. "placement:strength-max-push-ups-2027-01:1"), so the same thing is
  -- never posted twice.
  ref        text not null check (char_length(ref) <= 200),
  created_at timestamptz not null default now(),
  unique (user_id, ref)
);
create index if not exists activity_events_user_created_idx on public.activity_events (user_id, created_at desc);

create table if not exists public.activity_reactions (
  activity_id uuid not null references public.activity_events (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (activity_id, user_id)
);

create table if not exists public.activity_comments (
  id          uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activity_events (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index if not exists activity_comments_activity_idx on public.activity_comments (activity_id, created_at);

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

alter table public.social_settings    enable row level security;
alter table public.follows            enable row level security;
alter table public.activity_events    enable row level security;
alter table public.activity_reactions enable row level security;
alter table public.activity_comments  enable row level security;
alter table public.user_blocks        enable row level security;

revoke all on table public.social_settings, public.follows, public.activity_events,
  public.activity_reactions, public.activity_comments from anon, authenticated;
-- The server (SUPABASE_SERVICE_ROLE_KEY) does every read and write. Supabase usually grants this
-- already; said here so it never depends on that.
grant select, insert, update, delete on table public.social_settings, public.follows, public.activity_events,
  public.activity_reactions, public.activity_comments, public.user_blocks to service_role;

commit;

notify pgrst, 'reload schema';
