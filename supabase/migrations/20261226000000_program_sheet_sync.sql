-- Program workouts uploaded as CSV files (Admin > Upload). Paste this whole file into the
-- Supabase SQL Editor and run it. Safe to run more than once.
--
-- Until it's run the app works as before: members see the built-in workouts, and Admin > Upload
-- can still check a file and show what would change, but says to run this file before Confirm.
--
-- (The names say "sheet" and "sync" because this file was first written for a Google Sheets
-- sync, which CSV upload replaced; the tables and functions are the same, so running it again
-- over an earlier copy is fine. Each upload is one row in program_sheet_syncs, and sheet_title
-- holds the uploaded file's name.)
--
--   program_sheet_content   the uploaded workouts: one row per program (level_key 'flat'), or per
--                           program and level for programs with different workouts per level.
--                           content = { weeks: [...] }. Everyone can read it (the workouts are
--                           shown in the app); only the functions below write it.
--   program_sheet_syncs     the log: one row per confirmed upload, with when, who, a summary of
--                           what changed, and the rows before and after (so it can be undone).
--
-- Members' enrollment and progress (program_enrollments) are a separate table, keyed by program
-- id, week and day number, and nothing here reads or changes them.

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

create table if not exists public.program_sheet_content (
  program_id text not null check (char_length(program_id) between 1 and 80),
  level_key text not null check (char_length(level_key) between 1 and 40),
  content jsonb not null check (jsonb_typeof(content -> 'weeks') = 'array'),
  sync_id bigint,
  updated_at timestamptz not null default now(),
  primary key (program_id, level_key)
);
alter table public.program_sheet_content enable row level security;
revoke all on table public.program_sheet_content from anon, authenticated;
grant select on table public.program_sheet_content to anon, authenticated;

drop policy if exists "Anyone can read synced workouts" on public.program_sheet_content;
create policy "Anyone can read synced workouts" on public.program_sheet_content
  for select to anon, authenticated using (true);

create table if not exists public.program_sheet_syncs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_email text,
  sheet_title text,  -- the uploaded file's name
  summary jsonb not null default '{}'::jsonb,
  before_rows jsonb not null default '[]'::jsonb,  -- [{ program_id, level_key, content | null }]
  after_rows jsonb not null default '[]'::jsonb,
  undone_at timestamptz,
  undone_by_email text
);
alter table public.program_sheet_syncs enable row level security;
revoke all on table public.program_sheet_syncs from anon, authenticated;
grant select on table public.program_sheet_syncs to authenticated;

drop policy if exists "Trainers can read the sync log" on public.program_sheet_syncs;
create policy "Trainers can read the sync log" on public.program_sheet_syncs
  for select to authenticated using ((select public.is_trainer()));

-- ---------------------------------------------------------------------------------------------
-- Applying an upload
-- ---------------------------------------------------------------------------------------------
-- p_changes: [{ program_id, level_key, before: content | null, after: content | null }]
-- `before` is what the app saw when it worked out the preview. If any row no longer matches it
-- (another upload or an undo happened meanwhile), nothing is changed and 'stale' is raised, so the
-- admin reviews a fresh preview. after = null removes the row (back to the built-in workouts).
-- Returns the new log row's id.
create or replace function public.apply_program_sheet_sync(
  p_changes jsonb,
  p_summary jsonb,
  p_sheet_title text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change jsonb;
  v_current jsonb;
  v_before jsonb := '[]'::jsonb;
  v_after jsonb := '[]'::jsonb;
  v_id bigint;
begin
  if not public.is_trainer() then
    raise exception 'not_trainer' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'no_changes';
  end if;

  -- One upload or undo at a time.
  perform pg_advisory_xact_lock(hashtext('program_sheet_sync'));

  for v_change in select value from jsonb_array_elements(p_changes) loop
    select c.content into v_current
    from public.program_sheet_content c
    where c.program_id = v_change ->> 'program_id' and c.level_key = v_change ->> 'level_key';
    if v_current is distinct from (case when jsonb_typeof(v_change -> 'before') = 'object' then v_change -> 'before' end) then
      raise exception 'stale';
    end if;
    v_before := v_before || jsonb_build_array(jsonb_build_object(
      'program_id', v_change ->> 'program_id', 'level_key', v_change ->> 'level_key', 'content', v_current));
    v_after := v_after || jsonb_build_array(jsonb_build_object(
      'program_id', v_change ->> 'program_id', 'level_key', v_change ->> 'level_key',
      'content', case when jsonb_typeof(v_change -> 'after') = 'object' then v_change -> 'after' end));
  end loop;

  insert into public.program_sheet_syncs (created_by, created_by_email, sheet_title, summary, before_rows, after_rows)
  values (
    (select auth.uid()),
    lower((select auth.jwt()) ->> 'email'),
    left(p_sheet_title, 200),
    coalesce(p_summary, '{}'::jsonb),
    v_before,
    v_after
  )
  returning id into v_id;

  for v_change in select value from jsonb_array_elements(v_after) loop
    if jsonb_typeof(v_change -> 'content') = 'object' then
      insert into public.program_sheet_content (program_id, level_key, content, sync_id, updated_at)
      values (v_change ->> 'program_id', v_change ->> 'level_key', v_change -> 'content', v_id, now())
      on conflict (program_id, level_key)
      do update set content = excluded.content, sync_id = excluded.sync_id, updated_at = now();
    else
      delete from public.program_sheet_content
      where program_id = v_change ->> 'program_id' and level_key = v_change ->> 'level_key';
    end if;
  end loop;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Undoing the last upload
-- ---------------------------------------------------------------------------------------------
-- Puts back the workouts from before upload p_sync_id. Only the most recent upload that hasn't been
-- undone can be undone ('not_latest' otherwise); after that, the one before it can be, and so on.
create or replace function public.undo_program_sheet_sync(p_sync_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sync public.program_sheet_syncs;
  v_row jsonb;
begin
  if not public.is_trainer() then
    raise exception 'not_trainer' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('program_sheet_sync'));

  select * into v_sync from public.program_sheet_syncs
  where undone_at is null
  order by id desc
  limit 1;
  if v_sync.id is null or v_sync.id <> p_sync_id then
    raise exception 'not_latest';
  end if;

  for v_row in select value from jsonb_array_elements(v_sync.before_rows) loop
    if jsonb_typeof(v_row -> 'content') = 'object' then
      insert into public.program_sheet_content (program_id, level_key, content, sync_id, updated_at)
      values (v_row ->> 'program_id', v_row ->> 'level_key', v_row -> 'content', null, now())
      on conflict (program_id, level_key)
      do update set content = excluded.content, sync_id = null, updated_at = now();
    else
      delete from public.program_sheet_content
      where program_id = v_row ->> 'program_id' and level_key = v_row ->> 'level_key';
    end if;
  end loop;

  update public.program_sheet_syncs
  set undone_at = now(), undone_by_email = lower((select auth.jwt()) ->> 'email')
  where id = v_sync.id;
end;
$$;

-- Supabase gives every new function to anon and authenticated by default; only signed-in callers
-- (and inside, only the trainer) may use these.
revoke all on function public.apply_program_sheet_sync(jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.undo_program_sheet_sync(bigint) from public, anon, authenticated;
grant execute on function public.apply_program_sheet_sync(jsonb, jsonb, text) to authenticated;
grant execute on function public.undo_program_sheet_sync(bigint) to authenticated;

commit;
