-- Members only: nothing in the database can be read with the public (anon) key any more.
--
-- Kairos now shows a signed-out visitor only the welcome screen, the auth screens and the legal
-- pages (proxy.js). This closes the same door at the database: the anon role (a browser with no
-- session, or anyone holding the public key) loses every table, view and function in the public
-- schema, except the three the signup screens call before an account exists:
--   access_codes_status()               is Kairos invite-only?
--   check_access_code(text, boolean)    is this invite code valid? (checked before signup)
--   record_signup_agreements(uuid, jsonb)  the business signup form's agreement record
--
-- Signed-in members (the authenticated role) keep exactly the access they had: their grants and
-- the row-level security policies are not changed. Policies written "to anon, authenticated"
-- simply stop applying to anon, because anon can't reach the table at all.
--
-- The app's server reads the published custom challenges with the service role now
-- (app/lib/server/customChallengeStore.js), so SUPABASE_SERVICE_ROLE_KEY must be set in Vercel.
--
-- Storage buckets are not touched: files in public buckets (avatars, program images) are still
-- served by their public URL to anyone who has the exact link.
--
-- Safe to run more than once.

do $$
declare
  r record;
  had_auth boolean;
  had_service boolean;
begin
  -- Tables, views, materialized views and foreign tables.
  for r in
    select c.oid, n.nspname, c.relname, c.relkind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    execute format('revoke all on table %I.%I from anon', r.nspname, r.relname);
  end loop;

  -- Sequences.
  for r in
    select n.nspname, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S'
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    execute format('revoke all on sequence %I.%I from anon', r.nspname, r.relname);
  end loop;

  -- Functions. A function is executable by PUBLIC (every role, anon included) unless that was
  -- revoked, so take it from PUBLIC and anon, and give it back to the signed-in and service roles
  -- that could run it before.
  for r in
    select p.oid, p.oid::regprocedure::text as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    had_auth := has_function_privilege('authenticated', r.oid, 'execute');
    had_service := has_function_privilege('service_role', r.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', r.sig);
    if had_auth then
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
    if had_service then
      execute format('grant execute on function %s to service_role', r.sig);
    end if;
  end loop;

  -- What signup needs before there's an account.
  if to_regprocedure('public.access_codes_status()') is not null then
    grant execute on function public.access_codes_status() to anon;
  end if;
  if to_regprocedure('public.check_access_code(text, boolean)') is not null then
    grant execute on function public.check_access_code(text, boolean) to anon;
  end if;
  if to_regprocedure('public.record_signup_agreements(uuid, jsonb)') is not null then
    grant execute on function public.record_signup_agreements(uuid, jsonb) to anon;
  end if;

  -- The server's challenge registry reads these with the service role.
  if to_regclass('public.custom_challenges') is not null then
    grant select on table public.custom_challenges to service_role;
  end if;
  if to_regclass('public.challenge_controls') is not null then
    grant select on table public.challenge_controls to service_role;
  end if;
  if to_regclass('public.challenge_templates') is not null then
    grant select on table public.challenge_templates to service_role;
  end if;
end
$$;

-- New tables and functions made later don't go to anon either. Each is its own statement, so a
-- role that isn't allowed to change another role's defaults skips that one and carries on.
do $$
begin
  begin
    alter default privileges in schema public revoke all on tables from anon;
    alter default privileges in schema public revoke all on sequences from anon;
    alter default privileges in schema public revoke execute on functions from anon;
  exception when others then
    raise notice 'Default privileges for the current role not changed: %', sqlerrm;
  end;
  begin
    alter default privileges for role postgres in schema public revoke all on tables from anon;
    alter default privileges for role postgres in schema public revoke all on sequences from anon;
    alter default privileges for role postgres in schema public revoke execute on functions from anon;
  exception when others then
    raise notice 'Default privileges for postgres not changed: %', sqlerrm;
  end;
end
$$;

notify pgrst, 'reload schema';
