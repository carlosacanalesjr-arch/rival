-- Agreement acceptances (legal-agreements.md, "In-App Acceptance"): one row per user, document
-- and version, with the time and the IP address it was accepted from.
--
-- The browser never writes this table directly. Two security-definer functions are the only way
-- in, and they take the time (now()) and IP address from the request itself, so neither can be
-- made up by the client:
--   record_signup_agreements(user_id, acceptances)  called right after signUp, before the email
--                                                   is confirmed (so there's no session yet)
--   accept_agreements(acceptances)                  signed-in users: re-accepting after a
--                                                   version change, or a missed signup record
-- Rows are append-only: no update or delete for anyone but the service role.
--
-- No foreign key to auth.users on purpose: a waiver acceptance is a legal record, and it has to
-- survive the account being deleted.

create table if not exists public.agreement_acceptances (
  id          bigint generated always as identity primary key,
  user_id     uuid        not null,
  document    text        not null check (document in ('terms', 'guidelines', 'waiver', 'business')),
  version     text        not null check (char_length(version) between 1 and 32),
  accepted_at timestamptz not null default now(),
  ip_address  text,
  user_agent  text,
  source      text        not null check (source in ('signup', 'reaccept')),
  unique (user_id, document, version)
);

alter table public.agreement_acceptances enable row level security;

drop policy if exists "Users can read their own acceptances" on public.agreement_acceptances;
create policy "Users can read their own acceptances"
  on public.agreement_acceptances for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.agreement_acceptances from anon, authenticated;
grant select on table public.agreement_acceptances to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The caller's IP and user agent, from the headers the Supabase API gateway passes through.
-- cf-connecting-ip is set by Cloudflare in front of Supabase and can't be supplied by the client,
-- so it's preferred over x-forwarded-for, whose first entry the client could fake.
create or replace function public.agreement_request_ip()
returns text
language sql stable set search_path = ''
as $$
  select nullif(trim(coalesce(
    h ->> 'cf-connecting-ip',
    h ->> 'x-real-ip',
    split_part(h ->> 'x-forwarded-for', ',', 1)
  )), '')
  from (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json as h) s;
$$;

create or replace function public.agreement_request_user_agent()
returns text
language sql stable set search_path = ''
as $$
  select left(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json ->> 'user-agent', 512);
$$;

-- Validates and writes one batch. p_acceptances is a JSON array of {"document", "version"}.
create or replace function public.insert_agreement_acceptances(
  p_user_id uuid,
  p_acceptances jsonb,
  p_source text,
  p_require_all boolean
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_is_business boolean;
  v_docs text[];
  v_required text[];
  v_item jsonb;
begin
  if jsonb_typeof(p_acceptances) is distinct from 'array'
     or jsonb_array_length(p_acceptances) not between 1 and 10 then
    raise exception 'acceptances must be a non-empty array' using errcode = '22023';
  end if;

  select coalesce(u.raw_user_meta_data ->> 'accountType', 'athlete') = 'business'
    into v_is_business
    from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'Unknown account' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_acceptances) loop
    if jsonb_typeof(v_item -> 'document') is distinct from 'string'
       or jsonb_typeof(v_item -> 'version') is distinct from 'string' then
      raise exception 'Each acceptance needs a document and a version' using errcode = '22023';
    end if;
    if v_item ->> 'document' = 'business' and not v_is_business then
      raise exception 'Only business accounts accept the business terms' using errcode = '22023';
    end if;
  end loop;

  if p_require_all then
    select array_agg(distinct e ->> 'document') into v_docs from jsonb_array_elements(p_acceptances) e;
    v_required := array['terms', 'guidelines', 'waiver']
                  || case when v_is_business then array['business'] else array[]::text[] end;
    if not (v_docs @> v_required) then
      raise exception 'Every required agreement must be accepted' using errcode = '22023';
    end if;
  end if;

  -- The table's check constraints reject unknown documents and over-long versions.
  insert into public.agreement_acceptances (user_id, document, version, ip_address, user_agent, source)
  select p_user_id, e ->> 'document', e ->> 'version',
         public.agreement_request_ip(), public.agreement_request_user_agent(), p_source
  from jsonb_array_elements(p_acceptances) e
  on conflict (user_id, document, version) do nothing;
end;
$$;

-- Right after signUp. With email confirmation on, the new user has no session yet, so the account
-- is named by the id signUp returned. Only accepted for an account created in the last 15 minutes
-- that has no acceptances yet, so it can't be used to add records to anyone else's account.
create or replace function public.record_signup_agreements(p_user_id uuid, p_acceptances jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and (select auth.uid()) <> p_user_id then
    raise exception 'Not your account' using errcode = '42501';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id and u.created_at > now() - interval '15 minutes'
  ) then
    raise exception 'Signup window has closed' using errcode = '42501';
  end if;
  if exists (select 1 from public.agreement_acceptances a where a.user_id = p_user_id) then
    raise exception 'Already recorded' using errcode = '42501';
  end if;

  perform public.insert_agreement_acceptances(p_user_id, p_acceptances, 'signup', true);
end;
$$;

-- Signed-in users only; always records for the caller.
create or replace function public.accept_agreements(p_acceptances jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  perform public.insert_agreement_acceptances((select auth.uid()), p_acceptances, 'reaccept', false);
end;
$$;

revoke execute on function public.agreement_request_ip() from public, anon, authenticated;
revoke execute on function public.agreement_request_user_agent() from public, anon, authenticated;
revoke execute on function public.insert_agreement_acceptances(uuid, jsonb, text, boolean) from public, anon, authenticated;
revoke execute on function public.record_signup_agreements(uuid, jsonb) from public;
revoke execute on function public.accept_agreements(jsonb) from public, anon;
grant execute on function public.record_signup_agreements(uuid, jsonb) to anon, authenticated;
grant execute on function public.accept_agreements(jsonb) to authenticated;
