-- Migration: rate limiting for submit-application Edge Function + private photo bucket.
-- Run this against your Supabase project (SQL Editor or `supabase migration up`).

-- 1. Rate limiting table (fixed time window, per identifier).
-- The Edge Function calls the check_submission_rate_limit() RPC below,
-- which performs an atomic upsert/increment in PostgreSQL.
create table if not exists public.rate_limit_submissions (
  identifier text primary key,
  window_start timestamptz not null default now(),
  attempt_count integer not null default 1,
  updated_at timestamptz not null default now()
);

-- 2. Atomic rate-limit check RPC.
-- Returns { allowed, remaining, reset_at }.
-- Uses a fixed window aligned to the top of each hour.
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
set search_path = public
as $$
declare
  v_count integer;
  v_window_start timestamptz;
  v_window_end timestamptz;
begin
  v_window_start := date_trunc('hour', now());
  v_window_end := v_window_start + interval '1 hour';

  -- Insert new record for the current window, or reset if the stored window is stale.
  insert into public.rate_limit_submissions (identifier, window_start, attempt_count)
  values (p_identifier, v_window_start, 1)
  on conflict (identifier) do update
  set window_start = excluded.window_start,
      attempt_count = 1,
      updated_at = now()
  where public.rate_limit_submissions.window_start < v_window_start
  returning attempt_count into v_count;

  -- Existing window is still active: increment the counter atomically.
  if v_count is null then
    update public.rate_limit_submissions
    set attempt_count = attempt_count + 1,
        updated_at = now()
    where identifier = p_identifier
      and window_start = v_window_start
    returning attempt_count into v_count;
  end if;

  -- Defensive fallback: if somehow no row exists, treat as a fresh attempt.
  if v_count is null then
    v_count := 1;
  end if;

  if v_count > p_limit then
    return query select false, 0, v_window_end;
  else
    return query select true, p_limit - v_count, v_window_end;
  end if;
end;
$$;

-- 3. Make the application-photos bucket private.
-- No anonymous storage read policies are created. Access is through the
-- service-role Edge Function only, which issues short-lived signed URLs.
insert into storage.buckets (id, name, public)
values ('application-photos', 'application-photos', false)
on conflict (id) do update set public = false;
