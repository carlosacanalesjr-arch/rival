-- Challenge builder (Admin > Challenges): custom challenges, the admin's pause / hide / end-early
-- controls, edits to the weekly and monthly templates, challenge images and challenge join codes.
-- Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than once. Run
-- it after the access codes migration (20261225000000_access_codes.sql) so join codes work; it
-- still runs without it, and the join-code part is then skipped (run this file again afterwards).
--
-- Until it's run the app works exactly as before: only the code-made challenges exist, and
-- Admin > Challenges lists them but says to run this file before it can save anything.
--
--   custom_challenges     one row per custom challenge. Its settings are in `def` (see
--                         app/lib/customChallenges.js); visibility, publish_at, paused, hidden and
--                         ended_early_at are columns so the database decides who can see it:
--                         members see it once it isn't a draft and publish_at has passed; the
--                         trainer sees everything.
--   challenge_controls    pause / hide / end early on a code-made challenge (weekly Run, monthly
--                         Strength, …), by challenge id.
--   challenge_templates   the trainer's edits to the weekly/monthly templates (names, units, tiers):
--                         'goal_sports' (Running, HYROX, DEKA goal challenges) and
--                         'strength_competitive' (monthly competitive Strength).
--   challenge_code_grants who unlocked which code-only challenge with a join code.
--   storage: challenge-images  challenge pictures (public bucket, trainer-only uploads)
--
-- Join codes are access codes (Admin > Codes) of a new kind, 'challenge_access', tied to one
-- challenge. A member enters one on the challenge's join screen; redeem_challenge_code() checks it
-- the same way as every other code (active, dates, uses left, one per person, rate limit).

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
-- Custom challenges
-- ---------------------------------------------------------------------------------------------
create table if not exists public.custom_challenges (
  id             text primary key check (id ~ '^cc-[a-z0-9]{6,16}$'),
  def            jsonb not null check (jsonb_typeof(def) = 'object' and pg_column_size(def) <= 32768),
  visibility     text not null default 'draft' check (visibility in ('draft', 'scheduled', 'live')),
  -- When members can first see it: now for live, the chosen time for scheduled, null for a draft.
  publish_at     timestamptz,
  paused         boolean not null default false,
  hidden         boolean not null default false,
  ended_early_at timestamptz,
  -- Copied from def for the admin list's filters.
  category       text,
  starts_at      timestamptz,
  ends_at        timestamptz,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (visibility = 'draft' or publish_at is not null)
);
create index if not exists custom_challenges_starts_idx on public.custom_challenges (starts_at desc);

create or replace function public.custom_challenges_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists touch_row on public.custom_challenges;
create trigger touch_row before update on public.custom_challenges
  for each row execute function public.custom_challenges_touch();

alter table public.custom_challenges enable row level security;
revoke all on table public.custom_challenges from anon, authenticated;
grant select on table public.custom_challenges to anon, authenticated;
grant insert, update, delete on table public.custom_challenges to authenticated;

drop policy if exists "Published challenges are public" on public.custom_challenges;
create policy "Published challenges are public" on public.custom_challenges
  for select to anon, authenticated
  using (visibility <> 'draft' and publish_at is not null and publish_at <= now());

drop policy if exists "Trainer reads all challenges" on public.custom_challenges;
create policy "Trainer reads all challenges" on public.custom_challenges
  for select to authenticated using ((select public.is_trainer()));

drop policy if exists "Trainer adds challenges" on public.custom_challenges;
create policy "Trainer adds challenges" on public.custom_challenges
  for insert to authenticated with check ((select public.is_trainer()));

drop policy if exists "Trainer changes challenges" on public.custom_challenges;
create policy "Trainer changes challenges" on public.custom_challenges
  for update to authenticated
  using ((select public.is_trainer())) with check ((select public.is_trainer()));

drop policy if exists "Trainer deletes challenges" on public.custom_challenges;
create policy "Trainer deletes challenges" on public.custom_challenges
  for delete to authenticated using ((select public.is_trainer()));

-- ---------------------------------------------------------------------------------------------
-- Controls on code-made challenges
-- ---------------------------------------------------------------------------------------------
create table if not exists public.challenge_controls (
  challenge_id   text primary key check (char_length(challenge_id) between 1 and 120),
  paused         boolean not null default false,
  hidden         boolean not null default false,
  ended_early_at timestamptz,
  updated_at     timestamptz not null default now()
);

alter table public.challenge_controls enable row level security;
revoke all on table public.challenge_controls from anon, authenticated;
grant select on table public.challenge_controls to anon, authenticated;
grant insert, update, delete on table public.challenge_controls to authenticated;

drop policy if exists "Anyone reads controls" on public.challenge_controls;
create policy "Anyone reads controls" on public.challenge_controls
  for select to anon, authenticated using (true);

drop policy if exists "Trainer sets controls" on public.challenge_controls;
create policy "Trainer sets controls" on public.challenge_controls
  for all to authenticated
  using ((select public.is_trainer())) with check ((select public.is_trainer()));

-- ---------------------------------------------------------------------------------------------
-- Template edits
-- ---------------------------------------------------------------------------------------------
create table if not exists public.challenge_templates (
  key        text primary key check (key in ('goal_sports', 'strength_competitive')),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 65536),
  updated_at timestamptz not null default now()
);

alter table public.challenge_templates enable row level security;
revoke all on table public.challenge_templates from anon, authenticated;
grant select on table public.challenge_templates to anon, authenticated;
grant insert, update, delete on table public.challenge_templates to authenticated;

drop policy if exists "Anyone reads templates" on public.challenge_templates;
create policy "Anyone reads templates" on public.challenge_templates
  for select to anon, authenticated using (true);

drop policy if exists "Trainer edits templates" on public.challenge_templates;
create policy "Trainer edits templates" on public.challenge_templates
  for all to authenticated
  using ((select public.is_trainer())) with check ((select public.is_trainer()));

-- ---------------------------------------------------------------------------------------------
-- Join-code grants
-- ---------------------------------------------------------------------------------------------
create table if not exists public.challenge_code_grants (
  user_id      uuid not null references auth.users (id) on delete cascade,
  challenge_id text not null check (char_length(challenge_id) between 1 and 120),
  code_id      uuid,
  created_at   timestamptz not null default now(),
  primary key (user_id, challenge_id)
);

alter table public.challenge_code_grants enable row level security;
revoke all on table public.challenge_code_grants from anon, authenticated;
grant select on table public.challenge_code_grants to authenticated;

drop policy if exists "Own challenge grants" on public.challenge_code_grants;
create policy "Own challenge grants" on public.challenge_code_grants
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_trainer()));

-- Has the caller unlocked this code-only challenge? (server: joining)
create or replace function public.has_challenge_access(p_challenge text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_trainer() or ((select auth.uid()) is not null and exists (
    select 1 from public.challenge_code_grants g
    where g.user_id = (select auth.uid()) and g.challenge_id = p_challenge
  ));
$$;
revoke execute on function public.has_challenge_access(text) from public, anon;
grant execute on function public.has_challenge_access(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Join codes (needs the access codes migration; skipped without it)
-- ---------------------------------------------------------------------------------------------
do $do$
begin
  if to_regclass('public.access_codes') is null then
    raise notice 'access_codes is missing: run 20261225000000_access_codes.sql, then this file again, for challenge join codes.';
    return;
  end if;

  alter table public.access_codes add column if not exists challenge_id text
    check (challenge_id is null or challenge_id ~ '^cc-[a-z0-9]{6,16}$');
  alter table public.access_codes drop constraint if exists access_codes_kind_check;
  alter table public.access_codes add constraint access_codes_kind_check
    check (kind in ('app_access', 'program_access', 'discount', 'challenge_access'));
  alter table public.access_codes drop constraint if exists access_codes_challenge_check;
  alter table public.access_codes add constraint access_codes_challenge_check
    check (kind <> 'challenge_access' or challenge_id is not null);
  create index if not exists access_codes_challenge on public.access_codes (challenge_id) where challenge_id is not null;

  -- A member uses a join code on a challenge's join screen. Rate limited like every code.
  -- Returns { ok } or { ok: false, reason } (evaluate_access_code's reasons, plus wrong_kind and
  -- wrong_challenge).
  execute $f$
  create or replace function public.redeem_challenge_code(p_code text, p_challenge text)
  returns jsonb
  language plpgsql volatile security definer set search_path = ''
  as $$
  declare
    v_ip text := public.access_request_ip();
    v_user uuid := (select auth.uid());
    v_code public.access_codes;
    v_check jsonb;
  begin
    if v_user is null then
      raise exception 'Sign in first' using errcode = '42501';
    end if;
    if exists (select 1 from public.challenge_code_grants g where g.user_id = v_user and g.challenge_id = p_challenge) then
      return jsonb_build_object('ok', true, 'reason', null);
    end if;
    if public.access_code_rate_limited(v_ip, v_user) then
      return jsonb_build_object('ok', false, 'reason', 'rate_limited');
    end if;
    -- Lock the row so two people can't both take a code's last use.
    select * into v_code from public.access_codes c where c.code = public.normalize_access_code(p_code) for update;
    v_check := public.evaluate_access_code(p_code, v_user, false);
    if (v_check ->> 'ok')::boolean then
      if v_code.kind <> 'challenge_access' then
        v_check := jsonb_build_object('ok', false, 'reason', 'wrong_kind');
      elsif v_code.challenge_id is distinct from p_challenge then
        v_check := jsonb_build_object('ok', false, 'reason', 'wrong_challenge');
      end if;
    end if;
    perform public.log_access_code_attempt(v_ip, v_user, (v_check ->> 'ok')::boolean);
    if not (v_check ->> 'ok')::boolean then
      return jsonb_build_object('ok', false, 'reason', v_check ->> 'reason');
    end if;

    update public.access_codes set uses = uses + 1 where id = v_code.id;
    insert into public.access_code_redemptions (code_id, user_id, at_signup) values (v_code.id, v_user, false);
    insert into public.challenge_code_grants (user_id, challenge_id, code_id) values (v_user, p_challenge, v_code.id)
    on conflict (user_id, challenge_id) do nothing;
    return jsonb_build_object('ok', true, 'reason', null, 'challenge_id', p_challenge);
  end;
  $$;
  $f$;

  -- Admin: create join codes for one challenge (a custom code, or a batch of random ones).
  -- p_fields: { valid_from, valid_until, max_uses, one_per_person, note }.
  execute $f$
  create or replace function public.admin_create_challenge_codes(p_challenge text, p_fields jsonb, p_code text default null, p_count int default 1)
  returns jsonb
  language plpgsql volatile security definer set search_path = ''
  as $$
  declare
    v_batch uuid := case when coalesce(p_count, 1) > 1 then gen_random_uuid() end;
    v_code text;
    v_codes text[] := '{}';
  begin
    if not public.is_trainer() then
      raise exception 'Admins only' using errcode = '42501';
    end if;
    if p_challenge is null or p_challenge !~ '^cc-[a-z0-9]{6,16}$' then
      raise exception 'Join codes are for custom challenges' using errcode = '22023';
    end if;
    if p_count is null or p_count < 1 or p_count > 500 then
      raise exception 'Create between 1 and 500 codes at a time' using errcode = '22023';
    end if;
    if p_code is not null and p_count > 1 then
      raise exception 'A custom code is a single code; leave it blank to create a batch' using errcode = '22023';
    end if;
    if p_code is not null and exists (select 1 from public.access_codes c where c.code = public.normalize_access_code(p_code)) then
      raise exception 'The code % already exists', public.normalize_access_code(p_code) using errcode = '23505';
    end if;

    for i in 1 .. p_count loop
      if p_code is not null then
        v_code := public.normalize_access_code(p_code);
      else
        loop
          v_code := public.random_access_code(8);
          exit when not exists (select 1 from public.access_codes c where c.code = v_code) and not v_code = any (v_codes);
        end loop;
      end if;
      insert into public.access_codes (
        code, kind, applies_to, challenge_id, valid_from, valid_until, max_uses, one_per_person, new_members_only,
        note, batch_id, created_by
      ) values (
        v_code, 'challenge_access', 'membership', p_challenge,
        nullif(p_fields ->> 'valid_from', '')::timestamptz,
        nullif(p_fields ->> 'valid_until', '')::timestamptz,
        nullif(p_fields ->> 'max_uses', '')::int,
        coalesce((p_fields ->> 'one_per_person')::boolean, true),
        false,
        nullif(btrim(p_fields ->> 'note'), ''),
        v_batch,
        (select auth.uid())
      );
      v_codes := v_codes || v_code;
    end loop;

    return jsonb_build_object('batch_id', v_batch, 'codes', to_jsonb(v_codes));
  end;
  $$;
  $f$;

  -- The Redeem box in Profile (and the signup form) can't use a join code: it belongs on the
  -- challenge's join screen. Same as before for every other kind.
  execute $f$
  create or replace function public.apply_access_code(p_code text, p_user uuid, p_signup boolean)
  returns jsonb
  language plpgsql volatile security definer set search_path = ''
  as $$
  declare
    v_code public.access_codes;
    v_check jsonb;
    v_until timestamptz;
  begin
    -- Lock the row so two people can't both take a code's last use.
    select * into v_code from public.access_codes c where c.code = public.normalize_access_code(p_code) for update;
    v_check := public.evaluate_access_code(p_code, case when p_signup then null else p_user end, p_signup);
    if not (v_check ->> 'ok')::boolean then
      return v_check;
    end if;
    if v_code.kind = 'challenge_access' then
      return jsonb_build_object('ok', false, 'reason', 'challenge_code', 'kind', v_code.kind, 'challenge_id', v_code.challenge_id);
    end if;

    update public.access_codes set uses = uses + 1 where id = v_code.id;
    insert into public.access_code_redemptions (code_id, user_id, at_signup) values (v_code.id, p_user, p_signup);

    if v_code.kind = 'app_access' then
      insert into public.member_access (user_id, source, joined_with_code, free_until)
      values (p_user, 'code', v_code.id, now() + make_interval(days => v_code.days))
      on conflict (user_id) do update
        set free_until = greatest(coalesce(public.member_access.free_until, now()), now()) + make_interval(days => v_code.days),
            joined_with_code = coalesce(public.member_access.joined_with_code, excluded.joined_with_code)
      returning free_until into v_until;
    elsif v_code.kind = 'program_access' then
      select greatest(coalesce(max(g.expires_at), now()), now()) + make_interval(days => v_code.days) into v_until
      from public.program_access_grants g
      where g.user_id = p_user and g.program_id = v_code.program_id;
      insert into public.program_access_grants (user_id, program_id, code_id, expires_at)
      values (p_user, v_code.program_id, v_code.id, v_until);
    else
      insert into public.member_discounts (user_id, code_id, code, percent, months, applies_to, program_id)
      values (p_user, v_code.id, v_code.code, v_code.discount_percent, v_code.discount_months, v_code.applies_to, v_code.program_id);
    end if;

    return v_check || jsonb_build_object('until', v_until);
  end;
  $$;
  $f$;

  revoke execute on function public.apply_access_code(text, uuid, boolean) from public, anon, authenticated;
  revoke execute on function public.redeem_challenge_code(text, text), public.admin_create_challenge_codes(text, jsonb, text, int)
    from public, anon;
  grant execute on function public.redeem_challenge_code(text, text), public.admin_create_challenge_codes(text, jsonb, text, int)
    to authenticated;
end;
$do$;

-- ---------------------------------------------------------------------------------------------
-- Challenge images. Public bucket so <img> tags load them directly; only the trainer can upload,
-- replace, or delete. SVG isn't allowed (it can carry scripts).
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('challenge-images', 'challenge-images', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Trainer can read challenge images" on storage.objects;
create policy "Trainer can read challenge images" on storage.objects
  for select to authenticated
  using (bucket_id = 'challenge-images' and (select public.is_trainer()));

drop policy if exists "Trainer can upload challenge images" on storage.objects;
create policy "Trainer can upload challenge images" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'challenge-images' and (select public.is_trainer()));

drop policy if exists "Trainer can replace challenge images" on storage.objects;
create policy "Trainer can replace challenge images" on storage.objects
  for update to authenticated
  using (bucket_id = 'challenge-images' and (select public.is_trainer()))
  with check (bucket_id = 'challenge-images' and (select public.is_trainer()));

drop policy if exists "Trainer can delete challenge images" on storage.objects;
create policy "Trainer can delete challenge images" on storage.objects
  for delete to authenticated
  using (bucket_id = 'challenge-images' and (select public.is_trainer()));

commit;

notify pgrst, 'reload schema';
