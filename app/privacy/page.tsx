export default function PrivacyPage() {
  return (
    <div className="container">
      <h1 className="text-2xl font-bold mb-2">Privacy Notice</h1>
      <p className="mb-6 text-gray-600">
        Canada Work Opportunity is committed to protecting your personal
        information.
      </p>

      <div className="card">
        <h2 className="font-semibold mb-3">Data we collect</h2>
        <p className="mb-3">
          We only collect the information you provide when you apply or create
          an account:
        </p>
        <ul className="list-disc list-inside mb-3 text-sm text-gray-600">
          <li>Full name</li>
          <li>Email address</li>
          <li>Phone number</li>
          <li>Application type and message</li>
          <li>Consent preference</li>
        </ul>
        <p className="text-sm text-gray-600">
          We do not collect more data than necessary (data minimization).
        </p>
      </div>

      <div className="card">
        <h2 className="font-semibold mb-3">How your data is used</h2>
        <p className="mb-3 text-sm text-gray-600">
          Your application data is used solely to process your application for
          work opportunities. It is stored in an encrypted database with
          restricted access and is not shared with third parties.
        </p>
      </div>

      <div className="card">
        <h2 className="font-semibold mb-3">Data retention &amp; deletion</h2>
        <p className="mb-3 text-sm text-gray-600">
          We retain application data only as long as needed for processing and
          as required by law. You may request deletion of your personal data at
          any time by contacting us.
        </p>
      </div>

      <div className="card">
        <h2 className="font-semibold mb-3">Security</h2>
        <p className="mb-3 text-sm text-gray-600">
          All data is transmitted over HTTPS (TLS) and passwords are hashed with
          Argon2id. Access to administrative functions is restricted and
          rate-limited.
        </p>
      </div>

      <p className="mt-6 text-sm text-gray-500">
        Contact: <a href="mailto:noreply@your-domain.com">noreply@your-domain.com</a>
      </p>
    </div>
  );
}
