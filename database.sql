-- Canada Work Opportunity — Database Schema (Neon PostgreSQL)
--
-- Security notes:
--  - Create a restricted application role with only the permissions it needs.
--  - Never store plaintext passwords (use Argon2id via the application layer).
--  - Use parameterized queries; never concatenate user input into SQL.

-- Core tables
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,   -- Argon2id hash
  role          TEXT NOT NULL DEFAULT 'applicant', -- 'applicant' | 'admin'
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS applications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name       TEXT NOT NULL,
  email           TEXT NOT NULL,
  phone           TEXT NOT NULL,
  message         TEXT,
  application_type TEXT NOT NULL,
  consent         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Restricted application role (example; adjust for your Neon project)
-- CREATE ROLE app_user;
-- GRANT CONNECT ON DATABASE <db> TO app_user;
-- GRANT USAGE ON SCHEMA public TO app_user;
-- GRANT SELECT, INSERT, UPDATE ON users, applications TO app_user;
-- REVOKE ALL ON users, applications FROM PUBLIC;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_applications_email ON applications(email);
CREATE INDEX IF NOT EXISTS idx_applications_created_at ON applications(created_at);
