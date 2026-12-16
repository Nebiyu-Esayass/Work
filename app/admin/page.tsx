import { auth } from '@/app/api/auth/[...nextauth]/route';
import { redirect } from 'next/navigation';

/**
 * Admin dashboard — server component.
 *
 * Protected: only users with role 'admin' may access.
 * Role is checked from the Auth.js session (JWT).
 */
export default async function AdminPage() {
  const session = await auth();

  if (!session || (session.user as any)?.role !== 'admin') {
    redirect('/login');
  }

  return (
    <div className="container">
      <h1 className="text-2xl font-bold mb-2">Admin Dashboard</h1>
      <p className="mb-6 text-gray-600">
        Welcome, {(session.user as any)?.email}. This area is restricted to
        administrators.
      </p>
      <div className="card">
        <h2 className="font-semibold mb-3">Applications</h2>
        <p className="text-sm text-gray-600">
          Application management coming soon. Connect this view to the
          applications table with role-based access control.
        </p>
      </div>
    </div>
  );
}
