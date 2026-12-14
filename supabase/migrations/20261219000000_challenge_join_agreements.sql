-- Challenge join agreements: a record each time a member taps "I agree, let's go" on a challenge's
-- join screen (app/components/JoinWelcomeSheet.js). Paste this whole file into the Supabase SQL
-- Editor and run it. Safe to run more than once. Until it's run, joining still works: the
-- agreement is saved on the member's challenge record only.
--
--   challenge_join_agreements   one row per join
--     user_id        the member
--     challenge_id   the app's challenge id (e.g. "run-week-30-2027-01-04", "strength-max-pushups-30s")
--     version        which wording they agreed to (JOIN_AGREEMENT_VERSION in app/lib/challengePoints.js)
--     agreed_at      when
--
-- Who can do what, enforced by the database: members add and read only their own rows, and nobody
-- can change or delete one (it's a record of what was agreed). Admins read them in the Table Editor.

create table if not exists public.challenge_join_agreements (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  challenge_id text not null check (char_length(challenge_id) between 1 and 100),
  version text not null check (char_length(version) between 1 and 40),
  agreed_at timestamptz not null default now()
);

create index if not exists challenge_join_agreements_user_challenge_idx
  on public.challenge_join_agreements (user_id, challenge_id);

alter table public.challenge_join_agreements enable row level security;

drop policy if exists "Members add their own join agreements" on public.challenge_join_agreements;
create policy "Members add their own join agreements"
  on public.challenge_join_agreements for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Members read their own join agreements" on public.challenge_join_agreements;
create policy "Members read their own join agreements"
  on public.challenge_join_agreements for select
  to authenticated
  using (user_id = auth.uid());

grant select, insert on public.challenge_join_agreements to authenticated;
