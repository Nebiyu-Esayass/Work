-- Least-privilege PostgreSQL role setup for Neon PostgreSQL
-- Run once as the Neon database owner / migration_owner after applying schema migrations.
-- Replace placeholder passwords before executing in a private SQL console.

BEGIN;

-- 1. Create roles if they do not exist
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'migration_owner') THEN
    CREATE ROLE migration_owner NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime LOGIN PASSWORD 'REPLACE_WITH_STRONG_RUNTIME_PASSWORD';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_submit') THEN
    CREATE ROLE app_submit LOGIN PASSWORD 'REPLACE_WITH_STRONG_SUBMIT_PASSWORD';
  END IF;
END $$;

-- 2. Revoke public defaults
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

-- 3. Allow runtime & submit roles to use schema public (no CREATE privileges)
GRANT USAGE ON SCHEMA public TO app_runtime, app_submit;

-- 4. app_runtime: full operational access to application, auth, audit, outbox, and rate-limit tables (no DDL)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  applications,
  users,
  accounts,
  sessions,
  verification_tokens,
  application_events,
  email_outbox,
  rate_limit_buckets
TO app_runtime;

-- 5. app_submit: strictly restricted public submission role
-- Can only INSERT into applications (no SELECT on applicant rows),
-- INSERT/UPDATE email_outbox by id, and manage rate_limit_buckets.
-- Cannot read applications or touch users/accounts/sessions.
GRANT INSERT ON TABLE applications TO app_submit;
GRANT SELECT (id), INSERT, UPDATE ON TABLE email_outbox TO app_submit;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE rate_limit_buckets TO app_submit;

COMMIT;
