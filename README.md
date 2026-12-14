# Canada Work Opportunity Demo

A bilingual demo application built with HTML, CSS, and JavaScript. It presents a work-opportunity form in Amharic and English.

> **Demo only:** This application is not affiliated with any government, employer, or work program. Avoid entering real personal information unless you intend to submit it to your own Supabase project.

## Features

- Switch between Amharic and English.
- Choose a light or dark theme.
- Use a responsive application form with client-side validation.
- Review accessible validation summaries and status messages.
- Select, preview, validate, or remove a photo before submission.
- Enable form submissions when the generated runtime configuration contains `NEXT_PUBLIC_SUPABASE_URL` and a public Supabase key. Without these values, the form explains that submissions are unavailable.
- Save applications and photos to Supabase; email notifications are not part of this project.
- Generate `runtime-config.js` during Vercel deployment so the static form can read public configuration without exposing server-only credentials.
- Use security headers, including Content Security Policy (CSP), `X-Frame-Options`, and `X-Content-Type-Options`.

## Project structure

- `index.html` — Page structure and form markup.
- `styles.css` — Layout, themes, responsive styling, and interface states.
- `script.js` — Language switching, validation, photo handling, form interactions, and Supabase submissions.
- `lib/supabaseClient.js` — Environment-based Supabase client for Next.js integration.
- `components/SupabaseTest.js` — Example Next.js client component for checking the Supabase connection.
- `components/Home.js` — Example Next.js home page with a Supabase connection test.
- `supabase/functions/submit-application/index.ts` — Edge Function that receives applications and photos, uploads photos to Supabase Storage, and inserts application records.
- `supabase/schema.sql` — Database setup for the `applications` table, row-level security (RLS), and the `application-photos` storage bucket.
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

Import the repository into Vercel and deploy from the repository root. The checked-in `vercel.json` intentionally treats this as a static site: it installs production dependencies only, runs `npm run generate:config`, and publishes the repository root so Vercel serves `index.html`. Keep the Vercel Framework Preset set to **Other** (or leave framework detection disabled); do not use `npm run build` or set the output directory to `public` for this static form.

In the Vercel project settings, add `NEXT_PUBLIC_SUPABASE_URL` and either `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` for each environment where submissions should work (such as Preview and Production). The build writes these public values into `runtime-config.js`, which is sent to the browser, so never use service-role keys or other server-only credentials here. Redeploy after changing these variables so the generated configuration is refreshed.

## Configure Supabase

The project uses Supabase for application submissions and includes the [`@supabase/supabase-js` package](https://github.com/supabase/supabase-js) for its Next.js integration.

This repository is configured for Supabase project ID `vkkezwntacfzyctveerm`, with the project URL `https://vkkezwntacfzyctveerm.supabase.co`.
Supabase dashboard: [open this project](https://supabase.com/dashboard/project/vkkezwntacfzyctveerm).

1. Copy `.env.example` to `.env` and add your project values:

   ```bash
   cp .env.example .env
   ```

   The example includes the legacy anon key for compatibility. For new setups, prefer the publishable key from the project's **Settings → API Keys** page.

2. Set these environment variables in your hosting provider:

   - `NEXT_PUBLIC_SUPABASE_URL` — Your Supabase project URL.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Your recommended public key, available from **Settings → API Keys** in the dashboard.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — A legacy public-key fallback.

   These `NEXT_PUBLIC_` values are intended for use in the browser. Never put service-role keys or other server-only secrets in browser configuration.

3. Set up the database and storage bucket by applying `supabase/schema.sql` in the Supabase SQL Editor or through your Supabase migration workflow. This creates the `applications` table, enables RLS, and creates the `application-photos` bucket.

4. On hosted Supabase, `SUPABASE_URL` and `SUPABASE_SECRET_KEYS` are supplied to Edge Functions automatically; this function reads the `default` secret key. It falls back to the legacy `SUPABASE_SERVICE_ROLE_KEY` and the optional `SERVICE_ROLE_KEY` compatibility variable. For local function testing, put any required custom values in `supabase/functions/.env`. Keep server-only keys out of source control and browser configuration.

5. Keep `.env` out of version control; it is already listed in `.gitignore`.

## Security

- Load Supabase configuration from environment variables; do not hardcode keys, URLs, or secrets in source files.
- Keep server-only credentials out of the browser. Only public Supabase values should be included in the generated runtime configuration.
- Configure security headers in `_headers` and the HTML metadata.
- Form submissions remain unavailable until the generated browser configuration includes the required public Supabase values.
- CI scans for hardcoded secrets and references to Cloudflare Turnstile.

## Demo and privacy

When Supabase is configured, form submissions are sent to your Supabase project. Photo previews stay in the browser until you submit the form; the selected photo is uploaded as part of that submission. Only use real personal information if you intend to send it to your own project.

## Technologies

- HTML, CSS, and JavaScript
- Vercel for deployment
- Git/GitHub for source control and CI
- Supabase for the database, storage, and Edge Function
- Next.js integration examples

## Tests

Run the test suite with:

```bash
npm test
```

GitHub Actions runs the CI checks on every push and pull request.
