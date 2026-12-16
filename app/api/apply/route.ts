import { NextResponse } from 'next/server';

import { applyRateLimit } from '@/lib/rate-limit';
import { validateBody, applicationSchema, type ApplicationInput } from '@/lib/validation';
import { query } from '@/lib/db';
import { sendApplicationConfirmation } from '@/lib/email';

/**
 * POST /api/apply
 *
 * Application submission endpoint.
 *
 * Security controls:
 * - Rate limited (5 per hour per IP identity)
 * - Server-side Zod validation (frontend validation is not trusted)
 * - Parameterized SQL query (Neon) — no SQL injection
 * - Confirmation email sent via Resend (server-side API key only)
 * - Data minimization: only fields required for the application are collected
 *
 * Returns 429 on rate limit, 400 on invalid input, 201 on success.
 */
export async function POST(request: Request): Promise<Response> {
  // 1. Rate limiting — use a server-side identity signal; fall back to IP
  let identity = 'anonymous';
  try {
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0].trim() : 'unknown';
    identity = ip;
  } catch {
    /* use default */
  }

  const limit = applyRateLimit(`apply:${identity}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many application submissions. Please try again later.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(Math.ceil((limit.resetAt - Date.now()) / 1000)),
        },
      }
    );
  }

  // 2. Parse and validate body server-side
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const validation = validateBody(applicationSchema, body);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const data: ApplicationInput = validation.data;

  // 3. Insert using parameterized query (never string concatenation)
  try {
    await query`
      INSERT INTO applications (full_name, email, phone, message, application_type, consent, created_at)
      VALUES (
        ${data.fullName},
        ${data.email},
        ${data.phone},
        ${data.message ?? null},
        ${data.applicationType},
        ${data.consent},
        NOW()
      )
    `;
  } catch (error) {
    console.error('[apply] Database insert failed:', error);
    return NextResponse.json(
      { error: 'Unable to submit application. Please try again later.' },
      { status: 500 }
    );
  }

  // 4. Send confirmation email (server-side only; API key never exposed)
  try {
    await sendApplicationConfirmation(data.email, data.fullName);
  } catch {
    // Email failure should not block application submission; log and continue
    console.error('[apply] Confirmation email failed');
  }

  return NextResponse.json(
    { message: 'Application submitted successfully.' },
    { status: 201 }
  );
}
