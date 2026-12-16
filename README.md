# Canada Work Opportunity

Secure job application portal for Canadian work opportunities.

## Stack

- Next.js 14 (App Router) + Vercel
- Auth.js — authentication & secure sessions
- Neon PostgreSQL — database (restricted roles)
- Resend — transactional email (server-side API key)
- Zod — server-side input validation
- Argon2id — password hashing
- Custom middleware — rate limiting + security headers + CSRF/origin validation

## Security Implementation

This repository implements the full recommended security architecture:

| Area | Implementation |
|------|----------------|
| HTTPS | Vercel automatic SSL + HSTS (middleware) |
| API validation | Zod schemas on all POST endpoints |
| Database | Neon; parameterized queries; restricted app role |
| Authentication | Auth.js (HTTP-only, Secure, SameSite cookies) |
| Passwords | Argon2id (`lib/hash.ts`) |
| Email | Resend, server-side only (`lib/email.ts`) |
| Rate limiting | In-memory limiter; apply/login/register (`lib/rate-limit.ts`) |
| Secrets | Vercel Environment Variables; `.env` gitignored |
| Security headers | CSP, HSTS, X-Content-Type-Options, Referrer-Policy, X-Frame-Options |
| Dependency scanning | Dependabot (`.github/dependabot.yml`) |
| Access control | Role-based admin routes |

See `SECURITY.md` for the full policy and pre-launch checklist.

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy the example file and fill in your values:

```bash
cp .env.example .env.local
```

Never commit `.env.local`. Real secrets go in Vercel Project Settings →
Environment Variables for production.

Required secrets:
- `DATABASE_URL` — Neon PostgreSQL connection string
- `AUTH_SECRET` — run `openssl rand -base64 32`
- `RESEND_API_KEY` — Resend API key (server-side only)

### 3. Set up the database

Apply `database.sql` to your Neon project. Create a restricted database role
for the application and grant only the permissions it needs.

### 4. Run locally

```bash
npm run dev
```

Open http://localhost:3000.

## Pre-Launch Checklist

Before enabling public submissions, verify every item in `SECURITY.md`:

- No private credentials in GitHub
- Neon database permissions tested
- Auth.js authentication tested
- Administrator access restricted
- Server-side validation working
- Rate limiting working
- Resend credentials protected
- Security headers configured
- Database backups tested
- Data deletion process available

## License

Private — do not distribute.
