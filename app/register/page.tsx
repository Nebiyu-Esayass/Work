'use client';

import { useState } from 'react';

export default function RegisterPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccess(false);
    setLoading(true);

    const formData = new FormData(event.currentTarget);
    const body = {
      fullName: formData.get('fullName'),
      email: formData.get('email'),
      password: formData.get('password'),
      role: 'applicant',
    };

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const json = await res.json();

      if (!res.ok) {
        setError(json.error || 'Registration failed. Please try again.');
        return;
      }

      setSuccess(true);
      (event.currentTarget as HTMLFormElement).reset();
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container">
      <h1 className="text-2xl font-bold mb-2">Register</h1>
      {error && <p className="error mb-4">{error}</p>}
      {success && (
        <p className="success mb-4">
          Account created successfully. You can now sign in.
        </p>
      )}
      <form onSubmit={handleSubmit} disabled={loading || success}>
        <label>
          Full name
          <input
            name="fullName"
            type="text"
            required
            minLength={2}
            maxLength={100}
            disabled={loading || success}
          />
        </label>
        <label>
          Email
          <input name="email" type="email" required disabled={loading || success} />
        </label>
        <label>
          Password (min 10 characters)
          <input
            name="password"
            type="password"
            required
            minLength={10}
            disabled={loading || success}
          />
        </label>
        <button
          type="submit"
          disabled={loading || success}
          className="btn"
        >
          {loading ? 'Creating...' : 'Create Account'}
        </button>
      </form>
      <p className="mt-4 text-sm text-gray-600">
        Already have an account?{' '}
        <a href="/login" className="text-blue-600">
          Sign In
        </a>
      </p>
    </div>
  );
}
