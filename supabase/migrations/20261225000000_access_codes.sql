-- Access and promo codes: invite-only signup, program access codes, discount codes, member
-- invites. Paste this whole file into the Supabase SQL Editor and run it. Safe to run more than
-- once. Run it after the Pilates migrations (20261208–20261211), as check_migrations.sql lists.
--
-- Until it's run the app works as before: signup needs no code, and Admin > Codes says to run
-- this file.
--
-- Turning invite-only on or off, and the member-invite numbers, are in Admin > Codes > Settings
-- (stored in access_settings below, so the database itself enforces them).
--
--   access_settings          one row: invite_only, member_invites (per member), member_invite_days,
--                            default_app_access_days, new_member_days
--   access_codes             every code. kind: 'app_access' (free membership days),
--                            'program_access' (a program for N days) or 'discount' (% off)
--   access_code_redemptions  who used which code, when
--   member_access            who's allowed into the app, and free membership until when. Every
--                            account that exists when this is run is added, so nobody already in
--                            is locked out.
--   program_access_grants    programs unlocked by a code, until when
--   member_discounts         discounts redeemed and waiting for checkout (see
--                            app/lib/payments/discounts.js)
--   access_code_attempts     recent code attempts, for rate limiting
--
-- How a code is checked: normalized (letters and digits, upper case), then refused if it doesn't
-- exist, is deactivated, isn't active yet or has expired, has no uses left, was already used by
-- this person (one use per person), or is for new members and this person isn't one (signed up in
-- the last new_member_days days). Signup takes only app access codes.
--
-- Rate limiting: 10 wrong codes in 15 minutes from one IP address (code checks before signup) or
-- one account (redeeming) blocks more attempts until the window passes. Signups themselves are
-- also limited per IP address by Supabase Auth.
--
-- Signup: the code entered on the signup form travels in the new user's metadata (inviteCode);
-- the trigger at the end of this file redeems it as the account is created. With invite-only on,
-- an email signup with no valid code is refused, so the account is never created. Accounts
-- created with Google or Apple can't carry a code, so they're created and then held at an
-- "Enter your invite code" screen until they redeem one.
--
-- Note: with invite-only on, users added from the Supabase dashboard (Add user / Invite) are
-- refused too, as they have no code. Turn invite-only off for a moment to add one that way.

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

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table if not exists public.access_settings (
  id int primary key default 1 check (id = 1),
  invite_only boolean not null default true,
  member_invites int not null default 3 check (member_invites between 0 and 50),
  member_invite_days int not null default 30 check (member_invite_days between 1 and 3650),
  default_app_access_days int not null default 30 check (default_app_access_days between 1 and 3650),
  new_member_days int not null default 7 check (new_member_days between 0 and 365),
  updated_at timestamptz not null default now()
);
insert into public.access_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.access_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{3,32}$'),
  kind text not null check (kind in ('app_access', 'program_access', 'discount')),
  -- membership, program (program_id says which) or all
  applies_to text not null default 'membership' check (applies_to in ('membership', 'program', 'all')),
  program_id text check (program_id is null or char_length(program_id) between 1 and 60),
  -- app_access: free membership days; program_access: days the program stays unlocked
  days int check (days is null or days between 1 and 3650),
  discount_percent int check (discount_percent is null or discount_percent between 1 and 100),
  -- how long the discount lasts: 1 = first month, 3 = three months; null = every month
  discount_months int check (discount_months is null or discount_months between 1 and 120),
  valid_from timestamptz,
  valid_until timestamptz,
  max_uses int check (max_uses is null or max_uses >= 1),
  uses int not null default 0,
  one_per_person boolean not null default true,
  new_members_only boolean not null default false,
  active boolean not null default true,
  -- 'admin' or 'member_invite' (owner_id is the member who shares it)
  source text not null default 'admin' check (source in ('admin', 'member_invite')),
  owner_id uuid references auth.users (id) on delete cascade,
  batch_id uuid,
  note text check (note is null or char_length(note) <= 200),
  created_by uuid,
  created_at timestamptz not null default now(),
  check (valid_until is null or valid_from is null or valid_until > valid_from),
  check (kind <> 'app_access' or days is not null),
  check (kind <> 'program_access' or (days is not null and program_id is not null)),
  check (kind <> 'discount' or discount_percent is not null)
);
create index if not exists access_codes_owner on public.access_codes (owner_id) where owner_id is not null;
create index if not exists access_codes_batch on public.access_codes (batch_id) where batch_id is not null;
create index if not exists access_codes_created on public.access_codes (created_at desc);

create table if not exists public.access_code_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.access_codes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  at_signup boolean not null default false,
  redeemed_at timestamptz not null default now()
);
create index if not exists access_code_redemptions_code on public.access_code_redemptions (code_id, redeemed_at desc);
create index if not exists access_code_redemptions_user on public.access_code_redemptions (user_id);

create table if not exists public.member_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- 'code' (joined with a code), 'existing' (here before invite-only), 'open' (joined while
  -- invite-only was off)
  source text not null default 'code',
  joined_with_code uuid references public.access_codes (id) on delete set null,
  free_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.program_access_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  program_id text not null,
  code_id uuid references public.access_codes (id) on delete set null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists program_access_grants_user on public.program_access_grants (user_id, program_id, expires_at desc);

create table if not exists public.member_discounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_id uuid references public.access_codes (id) on delete set null,
  code text not null,
  percent int not null,
  months int,
  applies_to text not null,
  program_id text,
  redeemed_at timestamptz not null default now(),
  -- set by checkout once the discount has been used (Stripe coupon), with the payment reference
  applied_at timestamptz,
  checkout_ref text
);
create index if not exists member_discounts_user on public.member_discounts (user_id) where applied_at is null;

create table if not exists public.access_code_attempts (
  id bigserial primary key,
  ip text,
  user_id uuid,
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists access_code_attempts_ip on public.access_code_attempts (ip, created_at desc) where ip is not null;
create index if not exists access_code_attempts_user on public.access_code_attempts (user_id, created_at desc) where user_id is not null;

-- Everyone already here keeps their access.
insert into public.member_access (user_id, source)
select u.id, 'existing' from auth.users u
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Row-level security: members read their own rows; the admin reads everything and manages
-- codes and settings. Everything else goes through the functions below.
-- ---------------------------------------------------------------------------------------------

alter table public.access_settings enable row level security;
alter table public.access_codes enable row level security;
alter table public.access_code_redemptions enable row level security;
alter table public.member_access enable row level security;
alter table public.program_access_grants enable row level security;
alter table public.member_discounts enable row level security;
alter table public.access_code_attempts enable row level security;

revoke all on table public.access_settings, public.access_codes, public.access_code_redemptions, public.member_access,
  public.program_access_grants, public.member_discounts, public.access_code_attempts from anon, authenticated;
grant select, update on table public.access_settings to authenticated;
grant select, update on table public.access_codes to authenticated;
grant select on table public.access_code_redemptions, public.member_access, public.program_access_grants, public.member_discounts
  to authenticated;

drop policy if exists "Admin reads access settings" on public.access_settings;
create policy "Admin reads access settings" on public.access_settings for select to authenticated using (public.is_trainer());
drop policy if exists "Admin changes access settings" on public.access_settings;
create policy "Admin changes access settings" on public.access_settings for update to authenticated
  using (public.is_trainer()) with check (public.is_trainer());

drop policy if exists "Admin reads codes" on public.access_codes;
create policy "Admin reads codes" on public.access_codes for select to authenticated using (public.is_trainer());
-- Deactivate / reactivate, note. Creating goes through admin_create_access_codes().
drop policy if exists "Admin changes codes" on public.access_codes;
create policy "Admin changes codes" on public.access_codes for update to authenticated
  using (public.is_trainer()) with check (public.is_trainer());

drop policy if exists "Admin reads redemptions" on public.access_code_redemptions;
create policy "Admin reads redemptions" on public.access_code_redemptions for select to authenticated
  using (public.is_trainer() or user_id = (select auth.uid()));

drop policy if exists "Own member access" on public.member_access;
create policy "Own member access" on public.member_access for select to authenticated
  using (user_id = (select auth.uid()) or public.is_trainer());

drop policy if exists "Own program grants" on public.program_access_grants;
create policy "Own program grants" on public.program_access_grants for select to authenticated
  using (user_id = (select auth.uid()) or public.is_trainer());

drop policy if exists "Own discounts" on public.member_discounts;
create policy "Own discounts" on public.member_discounts for select to authenticated
  using (user_id = (select auth.uid()) or public.is_trainer());

-- ---------------------------------------------------------------------------------------------
-- Helpers (not callable by members)
-- ---------------------------------------------------------------------------------------------

create or replace function public.normalize_access_code(p_code text)
returns text
language sql immutable
as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L): 32^8 ≈ 10^12 codes.
create or replace function public.random_access_code(p_length int default 8)
returns text
language plpgsql volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
  v_out text := '';
begin
  for i in 0 .. p_length - 1 loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  end loop;
  return v_out;
end;
$$;

-- The caller's IP address as Supabase's API saw it (null when unknown).
create or replace function public.access_request_ip()
returns text
language plpgsql stable
set search_path = ''
as $$
declare
  v_headers json;
begin
  v_headers := nullif(current_setting('request.headers', true), '')::json;
  return nullif(btrim(coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1))), '');
exception when others then
  return null;
end;
$$;

-- True when this IP address or account has had 10 wrong codes in the last 15 minutes.
create or replace function public.access_code_rate_limited(p_ip text, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (
    select count(*) from public.access_code_attempts a
    where not a.ok and a.created_at > now() - interval '15 minutes'
      and ((p_ip is not null and a.ip = p_ip) or (p_user is not null and a.user_id = p_user))
  ) >= 10;
$$;

create or replace function public.log_access_code_attempt(p_ip text, p_user uuid, p_ok boolean)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  insert into public.access_code_attempts (ip, user_id, ok) values (p_ip, p_user, p_ok);
  -- Keep the table small.
  if random() < 0.02 then
    delete from public.access_code_attempts where created_at < now() - interval '1 day';
  end if;
end;
$$;

-- Is this code usable by this person? Returns the code row's details and ok, or a reason:
-- invalid, inactive, not_yet, expired, used_up, already_used, new_members_only, wrong_kind.
-- p_user null = someone signing up (always a new member). p_signup = only app access codes count.
create or replace function public.evaluate_access_code(p_code text, p_user uuid, p_signup boolean)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_code public.access_codes;
  v_new_member boolean;
  v_window int;
  v_created timestamptz;
  v_reason text;
begin
  select * into v_code from public.access_codes c where c.code = public.normalize_access_code(p_code);
  if v_code.id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  if p_user is null then
    v_new_member := true;
  else
    select s.new_member_days into v_window from public.access_settings s where s.id = 1;
    select u.created_at into v_created from auth.users u where u.id = p_user;
    v_new_member := p_signup
      or not exists (select 1 from public.member_access m where m.user_id = p_user)
      or v_created > now() - make_interval(days => coalesce(v_window, 7));
  end if;

  v_reason := case
    when not v_code.active then 'inactive'
    when v_code.valid_from is not null and now() < v_code.valid_from then 'not_yet'
    when v_code.valid_until is not null and now() >= v_code.valid_until then 'expired'
    when v_code.max_uses is not null and v_code.uses >= v_code.max_uses then 'used_up'
    when p_user is not null and v_code.one_per_person and exists (
      select 1 from public.access_code_redemptions r where r.code_id = v_code.id and r.user_id = p_user
    ) then 'already_used'
    when p_user is not null and v_code.owner_id = p_user then 'own_invite'
    when v_code.new_members_only and not v_new_member then 'new_members_only'
    when p_signup and v_code.kind <> 'app_access' then 'wrong_kind'
  end;

  return jsonb_build_object(
    'ok', v_reason is null,
    'reason', v_reason,
    'kind', v_code.kind,
    'applies_to', v_code.applies_to,
    'program_id', v_code.program_id,
    'days', v_code.days,
    'discount_percent', v_code.discount_percent,
    'discount_months', v_code.discount_months,
    'valid_from', v_code.valid_from,
    'valid_until', v_code.valid_until
  );
end;
$$;

-- Uses the code for this person: checks it again under a lock, counts the use, records who used
-- it, and gives the benefit. Returns evaluate_access_code()'s answer plus what was given.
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

revoke execute on function public.normalize_access_code(text), public.random_access_code(int), public.access_request_ip(),
  public.access_code_rate_limited(text, uuid), public.log_access_code_attempt(text, uuid, boolean),
  public.evaluate_access_code(text, uuid, boolean), public.apply_access_code(text, uuid, boolean)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- What the app calls
-- ---------------------------------------------------------------------------------------------

-- Signup page: is invite-only on? (anyone)
create or replace function public.access_codes_status()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('invite_only', coalesce((select s.invite_only from public.access_settings s where s.id = 1), true));
$$;

-- Check a code without using it (signup form, Redeem box). Rate limited. Anyone.
create or replace function public.check_access_code(p_code text, p_signup boolean default true)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_ip text := public.access_request_ip();
  v_user uuid := (select auth.uid());
  v_result jsonb;
begin
  if public.access_code_rate_limited(v_ip, v_user) then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  v_result := public.evaluate_access_code(p_code, case when p_signup then null else v_user end, p_signup);
  perform public.log_access_code_attempt(v_ip, v_user, (v_result ->> 'ok')::boolean);
  -- Say no more than needed about a code that can't be used.
  if not (v_result ->> 'ok')::boolean and v_result ->> 'reason' not in ('not_yet', 'wrong_kind') then
    return jsonb_build_object('ok', false, 'reason', v_result ->> 'reason');
  end if;
  return v_result;
end;
$$;

-- A signed-in member uses a code (the "Enter your invite code" screen, or Redeem a code in
-- Profile). Rate limited.
create or replace function public.redeem_access_code(p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_ip text := public.access_request_ip();
  v_user uuid := (select auth.uid());
  v_needs_access boolean;
  v_result jsonb;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if public.access_code_rate_limited(v_ip, v_user) then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  -- Someone held at the invite screen can only use an app access code.
  v_needs_access := not exists (select 1 from public.member_access m where m.user_id = v_user)
    and coalesce((select s.invite_only from public.access_settings s where s.id = 1), true);
  v_result := public.apply_access_code(p_code, v_user, v_needs_access);
  perform public.log_access_code_attempt(v_ip, v_user, (v_result ->> 'ok')::boolean);
  return v_result;
end;
$$;

-- Everything the app needs about the caller's access, in one call.
create or replace function public.my_access()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_row public.member_access;
  v_invite_only boolean;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into v_row from public.member_access m where m.user_id = v_user;
  select s.invite_only into v_invite_only from public.access_settings s where s.id = 1;
  return jsonb_build_object(
    'has_access', v_row.user_id is not null or not coalesce(v_invite_only, true) or public.is_trainer(),
    'invite_only', coalesce(v_invite_only, true),
    'free_until', v_row.free_until,
    'programs', coalesce((
      select jsonb_agg(jsonb_build_object('program_id', g.program_id, 'expires_at', g.expires_at))
      from (
        select g.program_id, max(g.expires_at) as expires_at
        from public.program_access_grants g
        where g.user_id = v_user and g.expires_at > now()
        group by g.program_id
      ) g
    ), '[]'::jsonb),
    'discounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'code', d.code, 'percent', d.percent, 'months', d.months,
        'applies_to', d.applies_to, 'program_id', d.program_id, 'redeemed_at', d.redeemed_at
      ) order by d.redeemed_at)
      from public.member_discounts d where d.user_id = v_user and d.applied_at is null
    ), '[]'::jsonb),
    'server_now', now()
  );
end;
$$;

-- Has the caller unlocked this program with a code? (server routes, Pilates)
create or replace function public.has_program_access_code(p_program text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.program_access_grants g
    where g.user_id = (select auth.uid()) and g.program_id = p_program and g.expires_at > now()
  );
$$;

-- The caller's invite codes to share: creates them the first time (member_invites of them, each
-- one use, new members only, member_invite_days of free membership), then lists them with who
-- joined. Members only (not someone still held at the invite screen).
create or replace function public.my_invite_codes()
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_settings public.access_settings;
  v_have int;
  v_code text;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (select 1 from public.member_access m where m.user_id = v_user) then
    return jsonb_build_object('codes', '[]'::jsonb, 'allowed', 0);
  end if;
  select * into v_settings from public.access_settings s where s.id = 1;

  -- One at a time per member, so two open tabs don't both create a set.
  perform pg_advisory_xact_lock(hashtext('member_invites:' || v_user::text));
  select count(*) into v_have from public.access_codes c where c.owner_id = v_user and c.source = 'member_invite';
  while v_have < v_settings.member_invites loop
    loop
      v_code := public.random_access_code(8);
      exit when not exists (select 1 from public.access_codes c where c.code = v_code);
    end loop;
    insert into public.access_codes (code, kind, applies_to, days, max_uses, one_per_person, new_members_only, source, owner_id, created_by)
    values (v_code, 'app_access', 'membership', v_settings.member_invite_days, 1, true, true, 'member_invite', v_user, v_user);
    v_have := v_have + 1;
  end loop;

  return jsonb_build_object(
    'allowed', v_settings.member_invites,
    'codes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', c.code,
        'active', c.active,
        'used', c.uses >= coalesce(c.max_uses, 1),
        'joined', (
          select jsonb_agg(jsonb_build_object(
            -- First name and last initial only.
            'name', btrim(coalesce(u.raw_user_meta_data ->> 'firstName', 'A member') || ' ' ||
                    coalesce(left(u.raw_user_meta_data ->> 'lastName', 1) || '.', '')),
            'joined_at', r.redeemed_at
          ) order by r.redeemed_at)
          from public.access_code_redemptions r join auth.users u on u.id = r.user_id
          where r.code_id = c.id
        )
      ) order by c.created_at, c.code)
      from public.access_codes c where c.owner_id = v_user and c.source = 'member_invite'
    ), '[]'::jsonb)
  );
end;
$$;

-- Admin: create one code (p_code set, or generated) or a batch (p_count generated codes).
-- p_fields: kind, applies_to, program_id, days, discount_percent, discount_months, valid_from,
-- valid_until, max_uses, one_per_person, new_members_only, note. Returns the codes created.
create or replace function public.admin_create_access_codes(p_fields jsonb, p_code text default null, p_count int default 1)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_batch uuid := case when coalesce(p_count, 1) > 1 then gen_random_uuid() end;
  v_code text;
  v_codes text[] := '{}';
  v_kind text := p_fields ->> 'kind';
begin
  if not public.is_trainer() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_count is null or p_count < 1 or p_count > 1000 then
    raise exception 'Create between 1 and 1000 codes at a time' using errcode = '22023';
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
      code, kind, applies_to, program_id, days, discount_percent, discount_months, valid_from, valid_until,
      max_uses, one_per_person, new_members_only, note, batch_id, created_by
    ) values (
      v_code,
      v_kind,
      case v_kind when 'app_access' then 'membership' when 'program_access' then 'program'
        else coalesce(p_fields ->> 'applies_to', 'membership') end,
      case when v_kind = 'program_access' or p_fields ->> 'applies_to' = 'program' then nullif(p_fields ->> 'program_id', '') end,
      case when v_kind in ('app_access', 'program_access') then (p_fields ->> 'days')::int end,
      case when v_kind = 'discount' then (p_fields ->> 'discount_percent')::int end,
      case when v_kind = 'discount' then nullif(p_fields ->> 'discount_months', '')::int end,
      nullif(p_fields ->> 'valid_from', '')::timestamptz,
      nullif(p_fields ->> 'valid_until', '')::timestamptz,
      nullif(p_fields ->> 'max_uses', '')::int,
      coalesce((p_fields ->> 'one_per_person')::boolean, true),
      coalesce((p_fields ->> 'new_members_only')::boolean, false),
      nullif(btrim(p_fields ->> 'note'), ''),
      v_batch,
      (select auth.uid())
    );
    v_codes := v_codes || v_code;
  end loop;

  return jsonb_build_object('batch_id', v_batch, 'codes', to_jsonb(v_codes));
end;
$$;

-- Admin: who used a code, when (with their email and name).
create or replace function public.admin_access_code_redemptions(p_code_id uuid)
returns table (user_id uuid, email text, name text, redeemed_at timestamptz, at_signup boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_trainer() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return query
    select r.user_id, u.email::text,
      btrim(coalesce(u.raw_user_meta_data ->> 'firstName', '') || ' ' || coalesce(u.raw_user_meta_data ->> 'lastName', '')),
      r.redeemed_at, r.at_signup
    from public.access_code_redemptions r join auth.users u on u.id = r.user_id
    where r.code_id = p_code_id
    order by r.redeemed_at desc;
end;
$$;

-- Admin: the member who owns each invite code (for the code list).
create or replace function public.admin_access_code_owners(p_ids uuid[])
returns table (owner_id uuid, email text, name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_trainer() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text,
      btrim(coalesce(u.raw_user_meta_data ->> 'firstName', '') || ' ' || coalesce(u.raw_user_meta_data ->> 'lastName', ''))
    from auth.users u where u.id = any (p_ids);
end;
$$;

-- Checkout (later): mark a discount used once the payment went through. Called by the payment
-- webhook with the service role; see app/lib/payments/discounts.js.
create or replace function public.mark_discount_applied(p_discount_id uuid, p_checkout_ref text)
returns void
language sql volatile security definer set search_path = ''
as $$
  update public.member_discounts set applied_at = now(), checkout_ref = p_checkout_ref
  where id = p_discount_id and applied_at is null;
$$;

revoke execute on function public.access_codes_status(), public.check_access_code(text, boolean),
  public.redeem_access_code(text), public.my_access(), public.has_program_access_code(text),
  public.my_invite_codes(), public.admin_create_access_codes(jsonb, text, int),
  public.admin_access_code_redemptions(uuid), public.admin_access_code_owners(uuid[]),
  public.mark_discount_applied(uuid, text)
  from public, anon, authenticated;
grant execute on function public.access_codes_status(), public.check_access_code(text, boolean) to anon, authenticated;
grant execute on function public.redeem_access_code(text), public.my_access(), public.has_program_access_code(text),
  public.my_invite_codes(), public.admin_create_access_codes(jsonb, text, int),
  public.admin_access_code_redemptions(uuid), public.admin_access_code_owners(uuid[])
  to authenticated;
-- mark_discount_applied: service role only (no grant).

-- ---------------------------------------------------------------------------------------------
-- Signup: redeem the invite code as the account is created
-- ---------------------------------------------------------------------------------------------

create or replace function public.access_codes_on_signup()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := nullif(btrim(new.raw_user_meta_data ->> 'inviteCode'), '');
  v_email_signup boolean := coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'email';
  v_invite_only boolean := coalesce((select s.invite_only from public.access_settings s where s.id = 1), true);
  v_result jsonb;
begin
  if v_code is not null then
    v_result := public.apply_access_code(v_code, new.id, true);
    if (v_result ->> 'ok')::boolean then
      return new;
    end if;
    if v_invite_only and v_email_signup then
      raise exception 'Invite code not accepted (%)', v_result ->> 'reason' using errcode = '22023';
    end if;
  end if;

  if not v_invite_only then
    insert into public.member_access (user_id, source) values (new.id, 'open') on conflict (user_id) do nothing;
  elsif v_email_signup then
    raise exception 'An invite code is required to join' using errcode = '22023';
  end if;
  -- Google / Apple with invite-only on: created, then held at the invite screen in the app.
  return new;
end;
$$;

revoke execute on function public.access_codes_on_signup() from public, anon, authenticated;

drop trigger if exists access_codes_on_signup on auth.users;
create trigger access_codes_on_signup
  after insert on auth.users
  for each row execute function public.access_codes_on_signup();

-- ---------------------------------------------------------------------------------------------
-- Pilates: a program access code for 'Pilates' unlocks it (even before launch, and without a
-- trial or subscription) until the code's days run out. Only redefined if the Pilates
-- migrations have been run; these are the 20261211 versions plus the code check.
-- ---------------------------------------------------------------------------------------------

do $pilates$
begin
  if to_regprocedure('public.pilates_is_launched()') is null
     or to_regprocedure('public.pilates_trial_length()') is null
     or to_regclass('public.pilates_entitlements') is null then
    return;
  end if;

  execute $f$
    create or replace function public.pilates_has_access()
    returns boolean
    language sql stable security definer set search_path = ''
    as $body$
      select (select auth.uid()) is not null and (
        public.has_program_access_code('Pilates')
        or (public.pilates_is_launched() and (
          exists (
            select 1 from public.pilates_subscriptions s
            where s.user_id = (select auth.uid())
              and s.trial_started_at is not null
              and now() < s.trial_started_at + public.pilates_trial_length()
          )
          or exists (
            select 1 from public.pilates_entitlements e
            where e.user_id = (select auth.uid())
              and public.pilates_entitlement_is_live(e.status, e.current_period_end)
          )
        ))
      );
    $body$;
  $f$;

  execute $f$
    create or replace function public.get_pilates_access()
    returns jsonb
    language plpgsql security definer set search_path = ''
    as $body$
    declare
      v_uid uuid := (select auth.uid());
      v_trial_started timestamptz;
      v_trial_ends timestamptz;
      v_ent public.pilates_entitlements;
      v_code_until timestamptz;
      v_status text;
    begin
      if v_uid is null then
        raise exception 'Sign in first' using errcode = '42501';
      end if;

      select max(g.expires_at) into v_code_until
      from public.program_access_grants g
      where g.user_id = v_uid and g.program_id = 'Pilates' and g.expires_at > now();

      if not public.pilates_is_launched() and v_code_until is null then
        return jsonb_build_object('status', 'not_launched', 'has_access', false, 'server_now', now());
      end if;

      select s.trial_started_at into v_trial_started
      from public.pilates_subscriptions s where s.user_id = v_uid;
      v_trial_ends := v_trial_started + public.pilates_trial_length();

      select * into v_ent
      from public.pilates_entitlements e
      where e.user_id = v_uid and public.pilates_entitlement_is_live(e.status, e.current_period_end)
      order by e.current_period_end desc nulls first
      limit 1;

      v_status := case
        when v_ent.user_id is not null then 'active'
        when v_code_until is not null then 'code'
        when v_trial_started is null then 'none'
        when now() < v_trial_ends then 'trial'
        else 'trial_expired'
      end;

      return jsonb_build_object(
        'status', v_status,
        'has_access', v_status in ('active', 'trial', 'code'),
        'paid_via', v_ent.provider,
        'trial_started_at', v_trial_started,
        'trial_ends_at', v_trial_ends,
        'current_period_end', v_ent.current_period_end,
        'code_ends_at', v_code_until,
        'server_now', now()
      );
    end;
    $body$;
  $f$;
end
$pilates$;

commit;

notify pgrst, 'reload schema';
