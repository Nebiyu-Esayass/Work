# Security Policy — Canada Work Opportunity

## Supported Versions

| Version | Supported |
|---------|-----------|
| 1.0.x   | ✅        |

## Security Architecture

This application follows the recommended security stack for the Canada Work
Opportunity website. See the full security recommendation document for the
complete rationale.

| Layer             | Implementation                  |
|-------------------|---------------------------------|
| HTTPS             | Vercel automatic SSL + HSTS     |
| API validation    | Zod (server-side)               |
| Database          | Neon PostgreSQL (restricted roles) |
| Authentication    | Auth.js (secure sessions)       |
| Password hashing  | Argon2id                        |
| Email             | Resend (server-side API key)    |
| Rate limiting     | Server-side rate limiter        |
| Secrets           | Vercel Environment Variables    |
| Security headers  | CSP, HSTS, X-Content-Type-Options |
| Dependency scanning | Dependabot                   |
| Monitoring        | Vercel Logs                     |
| Backups           | Scheduled encrypted DB exports  |

## Critical Launch Requirements

Before enabling public application submissions, verify every item:

- [ ] No private credentials exposed in GitHub (run secret scanning).
- [ ] `.env` files are in `.gitignore` and never committed.
- [ ] Neon database permissions tested (restricted roles).
- [ ] Auth.js authentication tested (login, session, logout).
- [ ] Administrator access restricted (role-based, MFA where supported).
- [ ] Server-side validation working (Zod schemas on all endpoints).
- [ ] Rate limiting working (apply, login, register).
- [ ] Resend credentials protected (server-side only, not `NEXT_PUBLIC_`).
- [ ] Security headers configured (CSP, HSTS, X-Content-Type-Options).
- [ ] Database backups tested (scheduled, encrypted).
- [ ] Application data deletion process available.
- [ ] No unexpected paid usage or automatic upgrades.

**Strong recommendation:** Keep public submissions disabled until all critical
security tests pass.

## Reporting a Vulnerability

Please disclose security issues responsibly. Do not open public issues for
security vulnerabilities. Contact the repository maintainer directly.

## Environment Variables

| Variable           | Secret? | Notes                              |
|--------------------|---------|------------------------------------|
| DATABASE_URL       | Yes     | Neon connection string (server only) |
| AUTH_SECRET        | Yes     | `openssl rand -base64 32`          |
| AUTH_URL           | No      | Public auth URL                    |
| RESEND_API_KEY     | Yes     | Server only; never `NEXT_PUBLIC_`  |
| RESEND_FROM_EMAIL  | No      | Verified sender domain             |
| NEXT_PUBLIC_SITE_URL | No    | Safe for frontend                  |

Never commit real values. Use `.env.example` as a template and Vercel
Environment Variables for production.
