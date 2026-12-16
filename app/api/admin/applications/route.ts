import { NextResponse } from 'next/server';
import { auth } from '@/app/api/auth/[...nextauth]/route';
import { query } from '@/lib/db';

/**
 * GET /api/admin/applications
 *
 * Administrator-only: list submitted applications.
 *
 * Security controls:
 * - Role-based access: only 'admin' role may call this endpoint
 * - Auth.js session verified on every request (HTTP-only cookie)
 * - Parameterized query
 */
export async function GET(request: Request): Promise<Response> {
  const session = await auth();
  if (!session || (session.user as any)?.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden: admin access required.' }, { status: 403 });
  }

  try {
    const rows = await query<{ id: string; full_name: string; email: string; application_type: string; created_at: string }[]>`
      SELECT id, full_name, email, application_type, created_at
      FROM applications
      ORDER BY created_at DESC
      LIMIT 100
    `;
    return NextResponse.json({ applications: rows });
  } catch (error) {
    console.error('[admin/applications] Fetch failed:', error);
    return NextResponse.json(
      { error: 'Unable to fetch applications.' },
      { status: 500 }
    );
  }
}
