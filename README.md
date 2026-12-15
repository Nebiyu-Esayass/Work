# Canada Work Opportunity Demo

A bilingual demo application built with HTML, CSS, and JavaScript. It presents a work-opportunity form in Amharic and English.

> **Demo only:** This application is not affiliated with any government, employer, or work program. Avoid entering real personal information unless you intend to submit it to your own Supabase project.

## Features

- Switch between Amharic and English.
- Choose a light or dark theme.
- Use a responsive application form with client-side validation.
- Review accessible validation summaries and status messages.
- Select, preview, validate, or remove a photo before submission.
- Submit applications only when **both** sides of the independent switch are explicitly enabled: `PUBLIC_SUBMISSIONS_ENABLED=true` in the generated browser configuration and in the Edge Function's server secrets. The default is `false` everywhere, and adding Supabase credentials alone never enables submissions. Without them, the form explains that submissions are unavailable.
- Save applications and photos to Supabase; submissions require a Supabase anonymous Auth session and are rate-limited by the verified user ID. Email notifications are not part of this project.
- Administrator photo retrieval uses a publishable/anon-key Auth client for JWT verification, optional AAL2, per-administrator rate limiting, server-only audit logging, and short-lived signed URLs; the service role is used only for privileged operations.
- Generate `runtime-config.js` during Vercel deployment so the static form can read public configuration without exposing server-only credentials.
- Use security headers, including Content Security Policy (CSP), `X-Frame-Options`, and `X-Content-Type-Options`.

## Project structure

- `index.html` — Page structure and form markup.
- `styles.css` — Layout, themes, responsive styling, and interface states.
- `script.js` — Language switching, validation, photo handling, form interactions, and Supabase submissions.
- `lib/supabaseClient.js` — Environment-based Supabase client for Next.js integration.
- `components/SupabaseTest.js` — Example Next.js client component for checking the Supabase connection.
- `components/Home.js` — Example Next.js home page with a Supabase connection test.
- `supabase/functions/submit-application/index.ts` — Authenticated Edge Function that obtains a Supabase Auth-verified user, keeps hCaptcha as an additional bot check, rate-limits by the verified user ID (sub), uploads the photo to the private bucket, stores the photo path and verified user ID, and inserts the application. It issues no photo URL and ignores any user ID in the request body.
- `supabase/functions/get-application-photo/index.ts` — Administrator-only Edge Function. It verifies the caller with a publishable/anon-key Auth client, enforces trusted server-side admin claims (and optional AAL2), applies per-administrator rate limiting, records access in `admin_photo_access_audit`, and mints a 5-minute signed URL using the service-role client only for the privileged lookup/signing.
- `supabase/functions/_shared/security.mjs` — Pure shared helpers (submission switch parsing, origin allowlist, bearer parsing, administrator checks, signed-URL expiry, legacy photo-path resolution).
- `supabase/functions/_shared/auth-identity.mjs` — Pure helpers for verified-user resolution, submission/admin rate-limit identifiers, application-row construction (ignoring body-supplied IDs), AAL2 checks, and audit-entry construction.
- `supabase/schema.sql` — Database setup for the `applications` table (including `user_id` and `photo_path`), the server-only audit table, row-level security, least-privilege grants, and the private `application-photos` storage bucket.
- `supabase/migrations/002_rate_limiting_and_private_photos.sql` — Sliding-window rate limiting, the restricted `check_submission_rate_limit` RPC, `photo_path` backfill for legacy rows, private bucket enforcement, and explicit `service_role` grants.
- `supabase/migrations/003_admin_photo_audit_and_user_id.sql` — Adds `applications.user_id`, creates the server-only `admin_photo_access_audit` table, and applies least-privilege grants.
- `scripts/build-dist.mjs` — Production build: copies only `index.html`, `styles.css`, and `script.js` into `dist/` and generates `dist/runtime-config.js` from public variables.
- `.env.example` — Template for environment variables.
- `_headers` — Security headers for compatible static hosting providers.
- `.github/workflows/ci.yml` — Continuous integration checks for linting, secret scanning, and HTML validation.
- `__tests__/supabase.test.js` — Automated tests.

## Run locally

Install the dependencies, generate the browser runtime configuration, and start a local static file server:

```bash
npm install
npm run generate:config
python3 -m http.server 4173
```

Then open [http://localhost:4173/](http://localhost:4173/) in your browser.

## Deploy to Vercel

Import the repository into Vercel and deploy from the repository root. The checked-in `vercel.json` treats this as a static site with Framework Preset **Other** (`"framework": null`): it installs production dependencies only, runs `node scripts/build-dist.mjs`, and publishes the dedicated `dist/` output directory. Do not use `npm run build` (that runs the unrelated Next.js example build) or change the output directory.

Set only the **Vercel public variables** listed in [Configuration](#configuration-where-each-value-goes) in the Vercel project (for each environment where the form should be offered). After deploying, note the exact production hostname Vercel serves (for example the production domain shown in the Vercel dashboard) — you will need that verified value for `ALLOWED_ORIGINS` on the Supabase side. Never invent or guess a production hostname.

## Configuration: where each value goes

Two different stores are involved. Putting a value in the wrong one either breaks the site or leaks a credential, so keep them strictly separate. `.env.example` mirrors this split.

### SUPABASE SERVER SECRETS

Configure in **Supabase Dashboard → Project Settings → Edge Functions → Secrets** (or `supabase secrets set …`). For local Edge Function testing only, you may use `supabase/functions/.env`, which is not deployed to Vercel. These values are read only by Edge Functions:

| Variable | Where it comes from |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` (or the platform-supplied `SUPABASE_SECRET_KEYS` with a `default` key, plus the auto-supplied `SUPABASE_URL`) | Supabase Dashboard → Settings → API Keys: the secret/service-role key for this project. The functions read `SUPABASE_SECRET_KEYS.default` first, then fall back to `SUPABASE_SERVICE_ROLE_KEY` / `SERVICE_ROLE_KEY`. Used only for privileged DB/storage/audit operations. |
| `SUPABASE_PUBLISHABLE_KEY` (or legacy `SUPABASE_ANON_KEY`) | Supabase Dashboard → Settings → API Keys: the publishable/anon key. Public, but it must be configured in the Edge Function environment so the functions can call Supabase Auth `getUser()` with a non-service client. Never use the service-role key for Auth verification. |
| `HCAPTCHA_SECRET_KEY` | Your hCaptcha dashboard, for the same site as the site key below. |
| `REQUIRE_ADMIN_AAL2=false` | Optional. When `true`, administrator photo retrieval requires an AAL2/verified MFA factor as surfaced by Supabase Auth and fails closed otherwise. If your Auth integration does not surface AAL/factors, enforce MFA in Supabase Auth policy/hooks instead. |
| `ADMIN_PHOTO_RATE_LIMIT_MAX` / `ADMIN_PHOTO_RATE_LIMIT_WINDOW_SECONDS` | Optional per-administrator photo-retrieval limits (defaults: 30 per 3600 seconds). Uses the same sliding-window primitive with an `admin_photo:` identifier namespace. |
| `ALLOWED_ORIGINS` | Comma-separated exact origins (`scheme://host[:port]`). Set it to the **verified** production Vercel hostname once known, plus `http://localhost:4173` / `http://localhost:5173` only for local development. There is no default: unset means every browser origin is rejected. |
| `PUBLIC_SUBMISSIONS_ENABLED=false` | The server half of the submission switch. Only the exact value `true` enables submissions. Leave `false` in production until deployment is approved. |
| `ADMIN_USER_IDS` (optional) | Comma-separated Supabase Auth user UUIDs allowed to retrieve applicant photos. Alternative to the trusted `app_metadata` admin claim described below. |

### VERCEL PUBLIC VARIABLES

Configure in **Vercel Dashboard → Project → Settings → Environment Variables**, then redeploy so `scripts/build-dist.mjs` regenerates `runtime-config.js`. These values are sent to every browser, so they must be public:

| Variable | Where it comes from |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Dashboard → Settings → API: this project's URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase Dashboard → Settings → API Keys: the publishable key. (`NEXT_PUBLIC_SUPABASE_ANON_KEY` is still accepted as a legacy fallback.) |
| `HCAPTCHA_SITE_KEY` | Your hCaptcha dashboard (public site key for this site). |
| `PUBLIC_SUBMISSIONS_ENABLED=false` | The browser half of the submission switch. Only the exact value `true` enables the form's submit button, and the Edge Function independently enforces its own copy. Adding the Supabase URL/key above does **not** enable submissions by itself. Leave `false` until deployment is approved. |

Submissions now require a Supabase Auth session. The browser creates an anonymous user through Supabase Auth (`POST /auth/v1/signup`, or restores/refreshes an existing session) and sends the user's access token; the Edge Function verifies it with Supabase Auth and uses the verified `sub` as the rate-limit identity. **Anonymous sign-ins must be enabled** in the Supabase Auth settings (Authentication → Providers → Anonymous Sign-Ins); no separate secret is required for anonymous sign-in itself. Anonymous IDs are per browser profile/storage: clearing storage, using private mode, or using another browser/device creates a new user and a new rate-limit bucket. This gives stable per-session limiting and raises cost, but it is not a strong per-person identity; multiple anonymous accounts each get their own quota. Consider Supabase's anonymous sign-in rate limits/CAPTCHA and, if stronger accountability is required, email/phone authentication instead. The submission CAPTCHA remains an additional bot check; it is not the rate-limit identity.

Never put `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEYS`, `HCAPTCHA_SECRET_KEY`, or any server secret in a `NEXT_PUBLIC_` variable, in `runtime-config.js`, or in any browser-sent file. The publishable/anon key is public by design, but it must still be configured on the server for Auth verification.

## Configure Supabase

The project uses Supabase for application submissions and includes the [`@supabase/supabase-js` package](https://github.com/supabase/supabase-js) for its Next.js integration.

This repository is configured for Supabase project ID `vkkezwntacfzyctveerm`, with the project URL `https://vkkezwntacfzyctveerm.supabase.co`.
Supabase dashboard: [open this project](https://supabase.com/dashboard/project/vkkezwntacfzyctveerm).

1. Copy `.env.example` to `.env` for local static-site development only, and put only the **Vercel public variables** in it for the browser build. Server secrets do not belong in the repo-root `.env` that the Vercel build reads; put them in Supabase Edge Function secrets (or `supabase/functions/.env` for local function testing only).

2. Set the Vercel public variables and the Supabase server secrets exactly as listed in [Configuration](#configuration-where-each-value-goes). In particular, `PUBLIC_SUBMISSIONS_ENABLED` must be set to `false` on both sides until enabling submissions is explicitly approved, and `ALLOWED_ORIGINS` must list the verified production hostname — there is no permissive default.

3. Set up the database and storage bucket by applying `supabase/schema.sql`, then `supabase/migrations/002_rate_limiting_and_private_photos.sql`, then `supabase/migrations/003_admin_photo_audit_and_user_id.sql`, in the Supabase SQL Editor or through your Supabase migration workflow. Together they create the `applications` table (including `photo_path` and the verified `user_id`), enable RLS with least-privilege `service_role` grants, create the private `application-photos` bucket, install the sliding-window rate-limit RPC executable only by `service_role`, and create the server-only administrator photo-access audit table. All three files are written to be safe to re-run. If an earlier revision of migration 002 was already applied to a hosted project, apply the new statements as new migrations instead of rewriting the applied history.

4. Deploy both Edge Functions: `submit-application` and `get-application-photo`. On hosted Supabase, `SUPABASE_URL` and `SUPABASE_SECRET_KEYS` are supplied automatically; the functions read the `default` secret key and fall back to `SUPABASE_SERVICE_ROLE_KEY` / `SERVICE_ROLE_KEY`. Configure `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`) for Auth verification in each function. Keep server-only keys out of source control and browser configuration.

5. Keep `.env` and `supabase/functions/.env` out of version control; they are already listed in `.gitignore`.

## Administrator photo access

Applicant photos live in the **private** `application-photos` bucket. Submissions never receive a photo URL. Only the `get-application-photo` Edge Function can mint one, and only for an authenticated administrator. The function verifies the caller with a **publishable/anon-key Auth client** (Supabase Auth performs the cryptographic JWT verification), then uses the **service-role client only** for the privileged application lookup, signed-URL issuance, and audit inserts. Authorization uses trusted server-set claims only: `app_metadata` (`role: admin`, `roles` containing `admin`, or `is_admin: true`) or the server-only `ADMIN_USER_IDS` secret. User-editable `user_metadata` and client-provided flags are ignored. Optionally set `REQUIRE_ADMIN_AAL2=true` to require AAL2/verified MFA (fail closed if Supabase Auth does not surface it); enforce MFA in Supabase Auth policy/hooks if it does not.

1. Create the administrator's user in **Supabase Dashboard → Authentication → Users**.
2. Grant administrator rights with a trusted, server-set claim — either:
   - set the user's `app_metadata` to include `"role": "admin"` (for example with the service role via the Auth Admin API, `auth.admin.updateUserById(id, { app_metadata: { role: "admin" } })`, from a secure server-side context — never from the browser), **or**
   - set the server secret `ADMIN_USER_IDS` to that user's UUID (or a comma-separated list).

   User-editable profile metadata (for example `user_metadata`) and any client-provided admin flag are deliberately ignored, so an ordinary signed-in user cannot grant themselves access.
3. Sign in as that administrator to obtain a short-lived access token (for example `POST https://<project-ref>.supabase.co/auth/v1/token?grant_type=password` with the publishable key and the administrator's credentials, from a secure context).
4. Request the photo for an application id, presenting the token:

   ```bash
   curl -H "Authorization: Bearer <ADMIN_ACCESS_TOKEN>" -H "apikey: <NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY>" "https://<project-ref>.supabase.co/functions/v1/get-application-photo?application_id=<APPLICATION_ID>"
   ```

   Ordinary authenticated users receive `403`, invalid/expired/missing-token requests receive `401`, and no service credential or photo path is ever returned. A successful response contains a signed URL valid for **5 minutes** (`expiresInSeconds: 300`); request a fresh one when it expires. The signed URL is a short-lived bearer capability: anyone who obtains it can fetch until it expires, so do not log or share it and treat it as sensitive.

   Additional controls: per-administrator rate limiting (default 30 per 3600 seconds, configurable) reuses the restricted sliding-window RPC with an `admin_photo:` identifier namespace and fails closed with `503` if the database check fails. Every access attempt is written to the server-only `admin_photo_access_audit` table (admin user ID, application ID, storage path, outcome, truncated User-Agent, timestamp). Successful writes are fail-closed: if the audit insert fails, no signed URL is returned. Denied/not-found/signing-failure entries are best-effort. The table contains no access tokens or signed URLs and has no grants for `anon`/`authenticated`/`public`. The signed URL is issued only after the audit insert succeeds. A signed URL remains usable until expiry even if the administrator's access is later revoked; use short token lifetimes and, if immediate revocation is required, check authorization server-side per request rather than handing out a reusable URL.

### Older photos and legacy references

New submissions store the bucket object path in `applications.photo_path`, so administrator retrieval works immediately. Existing rows were investigated before this change:

- Rows created by the previous Edge Function stored `photo_url = null` and only the applicant's original client filename in `photo_file_name`. That filename cannot be mapped back to a bucket object from the database alone, and no application record or photo has been deleted.
- Rows whose `photo_url` contains a storage object URL (older public or signed URLs) are recovered automatically by the backfill `UPDATE` in migration 002, and the retrieval function also resolves such legacy URLs at read time.

To recover access to a pre-`photo_path` photo whose row has no usable reference:

1. In **Supabase Dashboard → Storage → application-photos**, list the bucket objects (do not delete or move any of them). Objects are named `<uuid>.<ext>` and the dashboard shows each object's creation time.
2. Match an object to its application row by creation-time proximity to `applications.created_at` for rows with a null/unusable `photo_path` (confirm by identity details on the row before assigning).
3. Backfill that row in the SQL Editor, for example:

   ```sql
   update public.applications
   set photo_path = '<uuid-from-storage-listing>.jpg'
   where id = <APPLICATION_ID> and photo_path is null;
   ```

4. Retrieve it through the administrator workflow above. If an object cannot be matched with confidence, leave the row untouched rather than guessing a path.

## Rate limiting and submission identity

Submissions require a Supabase Auth session. The browser obtains an anonymous session (restore, refresh, or create via `POST /auth/v1/signup`), sends the user's access token, and the Edge Function verifies it with Supabase Auth using a publishable/anon-key client. The rate-limit identifier is derived only from the verified user ID (`sub`): `user:<sub>`. Any `user_id`/`sub` in the request body is ignored; the database row also stores the verified `user_id`. hCaptcha remains an additional bot check but is **not** the rate-limit identity and is not hashed into a fallback bucket. The `check_submission_rate_limit` RPC (migration 002) provides a PostgreSQL-backed sliding window: a `rate_limit_events` log plus a per-identifier advisory transaction lock make concurrent checks atomic, old events are pruned, and the allowance is at most `RATE_LIMIT_MAX` events in the trailing `RATE_LIMIT_WINDOW_SECONDS`. This removes the fixed-hour burst where five attempts at 23:59 plus five at 00:00 would pass within a minute. If authentication, rate-limit derivation, or the rate-limit database operation fails, the Edge Function fails closed (401/503) and does not upload or insert.

**Anonymous identity limitations.** Anonymous users are per browser profile/storage. Clearing site storage, using a private window, or using another browser/device creates a new anonymous user with a new rate-limit bucket. Multiple anonymous accounts therefore each receive their own quota; this is expected, not a shared per-person limit. Anonymous sign-in itself is an abuse surface: enable Supabase's anonymous sign-in rate limits and CAPTCHA/project protections, and monitor sign-up volume. For stronger accountability, use email/phone authentication or a verified account system. Anonymous auth is not a substitute for identity verification; it primarily separates clients and raises the cost of unrestricted submission.

**IP-based and CAPTCHA-based limits are not used as the primary identity.** The implementation does not read `CF-Connecting-IP`, `X-Forwarded-For`, or `X-Real-IP` for submission limiting, so a spoofable or proxy-provided IP cannot choose a bucket. Do not add an IP header back without a controlled proxy that overwrites it from the socket; Supabase does not document a general client-IP header contract for Edge Functions, this runtime exposes no usable TCP remote address, and Vercel is not in the request path (the browser posts directly to Supabase). If you later add a trusted proxy, verify the exact public/custom path overwrites the header, normalize IPv6 to a `/64` prefix (and IPv4-mapped IPv6), reject private/loopback/link-local unless they are the known proxy, and treat the IP only as a secondary/defense-in-depth bucket. A CAPTCHA token is single-use and requires a solve; hashing a token would create a per-token bucket, not a per-user limit, and an attacker with a solving service could mint many tokens. That is why CAPTCHA is kept as bot protection, not as the rate-limit key.

**Administrator photo retrieval** uses a separate per-administrator limit (default 30 per 3600 seconds) with an `admin_photo:<sub>` namespace through the same restricted RPC.

## Security

- Load Supabase configuration from environment variables; do not hardcode keys, URLs, or secrets in source files.
- Keep server-only credentials out of the browser. Only public Supabase values should be included in the generated runtime configuration.
- Configure security headers in `_headers` and the HTML metadata.
- Public submissions are disabled by default. The browser form and the Edge Function each require an explicit `PUBLIC_SUBMISSIONS_ENABLED=true` in their own configuration store; Supabase credentials alone never enable submissions, and the Edge Function checks the switch before authentication, CAPTCHA verification, rate limiting, photo upload, database insertion, and any email notification.
- The Edge Function requires `ALLOWED_ORIGINS` to be explicitly configured with the verified production origin; there is no permissive production default, unapproved origins are rejected, and CORS is not treated as authentication.
- Submission rate limiting is database-backed and atomic (sliding window), keyed by the Supabase Auth-verified user ID (`sub`). Request-body user IDs are ignored, client forwarding headers are not used, hCaptcha is an additional bot check rather than the identity, and the function fails closed if authentication, identifier derivation, or the rate-limit database operation fails.
- Anonymous authentication is per browser profile; clearing storage/incognito or using another device creates a new user and rate-limit bucket. Anonymous sign-in must be enabled in Supabase Auth, and its own rate limits/CAPTCHA protections should be configured. It is not a strong per-person identity; multiple anonymous accounts each get a quota.
- Applicant photos are stored in a private bucket. Submissions persist only the storage path and verified user ID; retrieving a photo requires a valid Supabase Auth JWT for an administrator (trusted server-set claim or `ADMIN_USER_IDS`, optional AAL2) via `get-application-photo`. That function uses a publishable/anon-key Auth client for `getUser()` and the service role only for privileged DB/storage/audit operations, applies per-administrator rate limiting, writes server-only audit records, and returns a 5-minute signed URL. It does not expose secrets or photo paths to unauthorized users.
- Database permissions are least-privilege: `anon`/`authenticated` have no access to application rows, the audit table, the rate-limit table, or the rate-limit RPC; only the server-side `service_role` does, and `SECURITY DEFINER` functions pin a safe `search_path`. Migration 003 adds `applications.user_id` and `admin_photo_access_audit` with the same restrictions.
- The deployment has no Cloudflare dependency and does not assume Cloudflare is in front of Supabase. `CF-Connecting-IP` is not guaranteed; submission limiting no longer relies on any client IP header. Vercel serves the static site and is not a proxy to the Supabase Edge Function.
- CI scans for hardcoded secrets and references to Cloudflare Turnstile.

## Demo and privacy

When Supabase is configured, form submissions are sent to your Supabase project. Photo previews stay in the browser until you submit the form; the selected photo is uploaded as part of that submission. Only use real personal information if you intend to send it to your own project.

## Technologies

- HTML, CSS, and JavaScript
- Vercel for deployment
- Git/GitHub for source control and CI
- Supabase for the database, storage, and Edge Function
- Resend for email at the deployment level (this repository has no active email-sending integration, and tests send no email)
- Next.js integration examples

## Tests

Run the test suite with:

```bash
npm test
```

The suite covers the submission enable switch (browser, runtime-config generators, and Edge Function ordering), anonymous browser session acquisition, verified-token authentication and user-ID rate limiting, forged body user IDs, multiple anonymous account buckets, CAPTCHA failure, administrator auth/authz (including optional AAL2), per-administrator rate limiting, audit logging, rate-limit database failure, migration 003 grants/audit table, the origin allowlist, configuration separation, and production build-output inspection that runs `scripts/build-dist.mjs` in a temporary directory and asserts `dist/` contains only the expected public assets with no secrets. Tests never send real applications or email.

If `npm.ps1` is blocked by PowerShell execution policy, run the suite directly with `node node_modules/jest/bin/jest.js`.

Most tests are static/helper/model tests: they parse source, exercise pure ESM helpers with mocks, run the build script in temp directories, and inspect SQL. They do not execute Deno/Edge Functions or call a live Supabase Auth/Storage/Postgres. Invalid/expired JWT behavior is tested at the decision boundary with mocked Auth responses; the actual cryptographic verification is Supabase Auth's. Deployment verification should include a staging Supabase project with real tokens, anonymous sign-in enabled, the migration applied, concurrent RPC calls, spoofed/absent headers, admin token matrices, audit inserts, and signed-URL expiry.

GitHub Actions runs the CI checks on every push and pull request.
