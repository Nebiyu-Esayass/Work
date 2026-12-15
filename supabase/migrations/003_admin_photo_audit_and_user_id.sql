-- Migration 003: verified submission user IDs and administrator photo-access
-- audit logging.
--
-- Run after 002_rate_limiting_and_private_photos.sql. Statements are
-- idempotent. This migration does not enable public submissions; that is
-- controlled separately by PUBLIC_SUBMISSIONS_ENABLED on both sides
-- (default false).
--
-- Per-administrator rate limiting reuses the existing
-- public.check_submission_rate_limit RPC with an "admin_photo:" identifier
-- namespace and its own limit/window. That RPC remains executable only by
-- the service role; no new public execution grant is added.

-- 1. Record the verified Supabase Auth user (sub) on each submission.
-- Existing rows remain NULL and are preserved. The Edge Function ignores
-- any user_id/sub in the request body and uses only the verified token.
alter table public.applications
  add column if not exists user_id uuid;

comment on column public.applications.user_id is
  'Verified Supabase Auth user ID (sub) for the submission. Never taken from the request body.';

create index if not exists applications_user_id_idx
  on public.applications (user_id);

-- 2. Audit administrator photo retrievals.
-- Records who (admin user), which application, which storage path, the
-- outcome, and a truncated User-Agent. It intentionally does NOT store
-- access tokens, refresh tokens, signed URLs, or CAPTCHA tokens. The table
-- is server-only: browser roles have no access, and only the service role
-- may insert/select audit rows.
create table if not exists public.admin_photo_access_audit (
  id bigint generated always as identity primary key,
  admin_user_id uuid not null,
  application_id bigint,
  storage_path text,
  action text not null default 'retrieve_photo',
  outcome text not null,
  user_agent text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint admin_photo_access_audit_outcome_check
    check (outcome in (
      'success',
      'not_found',
      'no_photo_path',
      'signing_failed',
      'lookup_failed',
      'invalid_request'
    ))
);

create index if not exists admin_photo_access_audit_admin_created_idx
  on public.admin_photo_access_audit (admin_user_id, created_at desc);

create index if not exists admin_photo_access_audit_application_idx
  on public.admin_photo_access_audit (application_id);

alter table public.admin_photo_access_audit enable row level security;

revoke all on public.admin_photo_access_audit
  from public, anon, authenticated;
grant select, insert on public.admin_photo_access_audit to service_role;

-- 3. Ensure the applications table remains least-privilege after the
-- user_id addition: service_role only (insert for submissions, select for
-- administrator lookups). No browser-role grants are added.
revoke all on public.applications from public, anon, authenticated;
grant select, insert on public.applications to service_role;