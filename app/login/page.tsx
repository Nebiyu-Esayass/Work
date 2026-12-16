'use client';

import { useState } from 'react';
import { signIn } from '@auth/nextjs';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);

    const formData = new FormData(event.currentTarget);
    const email = formData.get('email') as string;
    const password = formData.get('password') as string;

    try {
      // signIn posts to Auth.js credentials callback
      // (/api/auth/callback/credentials), which is rate-limited by middleware
      // and validates via Zod + Argon2id with generic failure messages.
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        setError('Invalid email or password.');
        return;
      }

      window.location.href = '/admin';
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container">
      <h1 className="text-2xl font-bold mb-2">Sign In</h1>
      {error && <p className="error mb-4">{error}</p>}
      <form onSubmit={handleSubmit} disabled={loading}>
        <label>
          Email
          <input name="email" type="email" required disabled={loading} />
        </label>
        <label>
          Password
          <input name="password" type="password" required disabled={loading} />
        </label>
        <button type="submit" disabled={loading} className="btn">
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
      </form>
      <p className="mt-4 text-sm text-gray-600">
        Don't have an account?{' '}
        <a href="/register" className="text-blue-600">
          Register
        </a>
      </p>
    </div>
  );
}
