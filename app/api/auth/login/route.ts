import { NextResponse } from 'next/server';

/**
 * Deprecated: login is now handled by Auth.js credentials provider at
 * /api/auth/callback/credentials (rate-limited by middleware).
 * This route is kept only to return a clean 405 if called directly.
 */
export async function POST(): Promise<Response> {
  return NextResponse.json(
    { error: 'Use /api/auth/callback/credentials for login.' },
    { status: 405 }
  );
}

export async function GET(): Promise<Response> {
  return NextResponse.json({ error: 'Method not allowed.' }, { status: 405 });
}


