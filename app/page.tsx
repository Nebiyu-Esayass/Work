import Link from 'next/link';

export default function HomePage() {
  return (
    <div className="container">
      <h1 className="text-2xl font-bold mb-2">Canada Work Opportunity</h1>
      <p className="mb-6 text-gray-600">
        Apply for work opportunities in Canada. All applications are submitted
        securely over HTTPS with server-side validation.
      </p>

      <div className="card">
        <h2 className="font-semibold mb-3">Submit an Application</h2>
        <p className="mb-4 text-sm text-gray-600">
          We collect only the information needed to process your application.
          Read our <a href="/privacy">privacy notice</a>.
        </p>
        <Link href="/apply" className="btn">
          Apply Now
        </Link>
      </div>

      <div className="card">
        <h2 className="font-semibold mb-3">Account</h2>
        <p className="mb-4 text-sm text-gray-600">
          Create an account or sign in to track your application.
        </p>
        <Link href="/login" className="btn">
          Sign In
        </Link>
        <Link href="/register" className="btn" style={{ marginLeft: '0.5rem' }}>
          Register
        </Link>
      </div>
    </div>
  );
}
