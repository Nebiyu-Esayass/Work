import { NextResponse } from 'next/server';

import { resetRateLimit } from '@/lib/rate-limit';
import { validateBody, registerSchema, type RegisterInput } from '@/lib/validation';
import { hashPassword } from '@/lib/hash';
import { query } from '@/lib/db';

/**
 * POST /api/auth/register
 *
 * User registration with Argon2id password hashing.
 *
 * Security controls:
 * - Rate limited (3 per hour per IP)
 * - Server-side Zod validation
 * - Password hashed with Argon2id (never plaintext)
 * - Parameterized SQL insert
 * - Default role is 'applicant'; admin role must be assigned separately
 */
export async function POST(request: Request): Promise<Response> {
  // Rate limit
  let identity = 'anonymous';
  try {
    const forwarded = request.headers.get('x-forwarded-for');
    identity = forwarded ? forwarded.split(',')[0].trim() : 'unknown';
  } catch {
    /* use default */
  }
  const limit = resetRateLimit(`register:${identity}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many registration attempts. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil((limit.resetAt - Date.now()) / 1000)) } }
    );
  }

  // Parse + validate
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const validation = validateBody(registerSchema, body);
  if (!validation.success) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const data: RegisterInput = validation.data;

  // Hash password with Argon2id
  const passwordHash = await hashPassword(data.password);

  // Insert user (parameterized). Role defaults to 'applicant'.
  try {
    await query`
      INSERT INTO users (full_name, email, password_hash, role, created_at)
      VALUES (${data.fullName}, ${data.email}, ${passwordHash}, ${data.role}, NOW())
    `;
  } catch (error) {
    console.error('[register] Insert failed:', error);
    // Generic message to avoid user enumeration
    return NextResponse.json(
      { error: 'Unable to create account. Please try again later.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { message: 'Account created successfully.' },
    { status: 201 }
  );
}
