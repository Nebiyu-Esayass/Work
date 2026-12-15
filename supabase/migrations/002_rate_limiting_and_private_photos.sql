-- Migration 002: rate limiting for submit-application, private photo bucket,
-- photo storage paths, and least-privilege database permissions.
--
-- Run this against your Supabase project (SQL Editor or `supabase migration up`).
-- Every statement is written to be safe to re-run. If an earlier version of
-- this file was already applied to a hosted project, do not rewrite its
-- migration history: apply the new statements from this revision instead
-- (for example as a new migration) so the hosted history stays intact.
--
-- NOTE: This migration does not enable public submissions. That is controlled
-- separately by the PUBLIC_SUBMISSIONS_ENABLED server secret and the matching
-- Vercel public variable, both of which default to false.

-- 1. Photo storage path on each application row.
-- New submissions store the bucket object path (for example "<uuid>.jpg")
-- here. The administrator-only get-application-photo Edge Function uses it
-- to mint short-lived signed URLs. Existing rows and photos are preserved.
alter table public.applications
  add column if not exists photo_path text;

comment on column public.applications.photo_path is
  'Storage object path inside the private application-photos bucket. Never a URL.';

-- Backfill rows whose legacy photo_url embeds a storage path, as both the
-- old public object URLs and signed object URLs contain
-- "/application-photos/<path>". Rows with a null photo_url (the previous
-- Edge Function stored only the client filename, which cannot be mapped
-- back to a bucket object) are left untouched; see the legacy photo
-- recovery steps in README.md. No application records or photos are deleted.
update public.applications
set photo_path = substring(photo_url from '/application-photos/([^?#]+)')
where photo_path is null
  and photo_url is not null
  and photo_url like '%/application-photos/%';

-- 2. Sliding-window rate-limit event log.
-- One row per allowed submission attempt. The previous fixed hourly
-- counter table (public.rate_limit_submissions), if present, is no longer
-- used by the RPC below and is hardened in section 5; it is not dropped so
-- existing data is preserved until an operator verifies it can be removed.
create table if not exists public.rate_limit_events (
  id bigint generated always as identity primary key,
  identifier text not null,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists rate_limit_events_identifier_created_idx
  on public.rate_limit_events (identifier, created_at desc);

-- 3. Atomic sliding-window rate-limit check RPC.
-- A per-identifier advisory transaction lock serializes concurrent checks
-- for the same identifier, so the count-then-insert sequence below is
-- atomic and concurrent submissions cannot exceed the limit. Attempts
-- older than the window are pruned opportunistically for that identifier.
-- Unlike a fixed hourly window, attempts just before an hour boundary do
-- not leave a fresh allowance immediately after it: the window is always
-- the trailing p_window_seconds ending now. Returns the same shape as
-- before: { allowed, remaining, reset_at }.
create or replace function public.check_submission_rate_limit(
  p_identifier text,
  p_limit integer default 5,
  p_window_seconds integer default 3600
)
returns table (
  allowed boolean,
  remaining integer,
  reset_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_window interval;
  v_count integer;
  v_oldest timestamptz;
begin
  if p_identifier is null
     or pg_catalog.btrim(p_identifier) = ''
     or p_limit is null
     or p_limit <= 0
     or p_window_seconds is null
     or p_window_seconds <= 0 then
    return query select false, 0, v_now;
    return;
  end if;

  v_window := p_window_seconds * interval '1 second';

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_identifier));

  delete from public.rate_limit_events
  where identifier = p_identifier
    and created_at <= v_now - v_window;

  select pg_catalog.count(*), pg_catalog.min(created_at)
    into v_count, v_oldest
  from public.rate_limit_events
  where identifier = p_identifier
    and created_at > v_now - v_window
    and created_at <= v_now;

  if v_count >= p_limit then
    return query select false, 0, coalesce(v_oldest, v_now) + v_window;
    return;
  end if;

  insert into public.rate_limit_events (identifier, created_at)
  values (p_identifier, v_now);

  return query
    select true,
           p_limit - (v_count + 1),
           coalesce(v_oldest, v_now) + v_window;
end;
$$;

-- 4. Make the application-photos bucket private.
-- No anonymous storage read policies are created. Access is through the
-- service-role Edge Functions only; submissions mint no URL at all and the
-- administrator-only function issues 5-minute signed URLs.
insert into storage.buckets (id, name, public)
values ('application-photos', 'application-photos', false)
on conflict (id) do update set public = false;

-- 5. Explicit least-privilege permissions.
-- The Edge Functions run with the service role. That role receives only
-- the grants it needs; anon and authenticated receive nothing on these
-- objects. RLS stays enabled with no permissive policies, so browser roles
-- cannot read application rows or rate-limit data even if a grant below
-- is ever relaxed by accident.

-- 5a. applications: service role may read rows (administrator photo
-- lookup) and insert rows (submissions). No browser-role access at all.
alter table public.applications enable row level security;
revoke all on public.applications from public, anon, authenticated;
grant select, insert on public.applications to service_role;

-- 5b. Sliding-window event log: no public access. The SECURITY DEFINER RPC
-- performs the writes as its owner; the explicit service_role grants keep
-- the intended server-side access auditable and least-privilege.
alter table public.rate_limit_events enable row level security;
revoke all on public.rate_limit_events from public, anon, authenticated;
grant select, insert, delete on public.rate_limit_events to service_role;
grant usage on sequence public.rate_limit_events_id_seq to service_role;

-- 5c. Legacy fixed-window table, if an earlier revision created it:
-- lock it down the same way. It is unused; drop it manually only after
-- verifying no deployed function still references it.
do $$
begin
  if pg_catalog.to_regclass('public.rate_limit_submissions') is not null then
    execute 'alter table public.rate_limit_submissions enable row level security';
    execute 'revoke all on public.rate_limit_submissions from public, anon, authenticated';
    execute 'grant select, insert, update, delete on public.rate_limit_submissions to service_role';
  end if;
end;
$$;

-- 5d. Rate-limit RPC: executable only by the server-side service role.
revoke all on function public.check_submission_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.check_submission_rate_limit(text, integer, integer)
  to service_role;
