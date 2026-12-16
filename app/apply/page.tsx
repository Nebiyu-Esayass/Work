'use client';

import { useState } from 'react';

export default function ApplyPage() {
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
      phone: formData.get('phone'),
      message: formData.get('message') || undefined,
      applicationType: formData.get('applicationType'),
      consent: formData.get('consent') === 'on',
    };

    try {
      const res = await fetch('/api/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const json = await res.json();

      if (!res.ok) {
        setError(json.error || 'Application failed. Please try again.');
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
      <h1 className="text-2xl font-bold mb-2">Submit Application</h1>
      <p className="mb-6 text-gray-600">
        All fields are required unless marked optional. Your data is encrypted
        in transit and handled per our privacy policy.
      </p>

      {error && <p className="error mb-4">{error}</p>}
      {success && (
        <p className="success mb-4">
          Thank you! Your application has been submitted successfully.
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
          <input
            name="email"
            type="email"
            required
            disabled={loading || success}
          />
        </label>

        <label>
          Phone (international format, e.g. +14165550123)
          <input
            name="phone"
            type="tel"
            required
            pattern="^\\+?[1-9]\\d{1,14}$"
            disabled={loading || success}
          />
        </label>

        <label>
          Application type
          <select name="applicationType" required disabled={loading || success}>
            <option value="" disabled>
              Select one
            </option>
            <option value="full-time">Full-time</option>
            <option value="part-time">Part-time</option>
            <option value="contract">Contract</option>
            <option value="internship">Internship</option>
          </select>
        </label>

        <label>
          Message (optional, max 2000 characters)
          <textarea
            name="message"
            rows={4}
            maxLength={2000}
            disabled={loading || success}
          />
        </label>

        <label style={{ flexDirection: 'row', alignItems: 'center', gap: '0.5rem' }}>
          <input
            name="consent"
            type="checkbox"
            required
            disabled={loading || success}
          />
          I consent to the processing of my application data.
        </label>

        <button
          type="submit"
          disabled={loading || success}
          className="btn"
        >
          {loading ? 'Submitting...' : 'Submit Application'}
        </button>
      </form>
    </div>
  );
}
