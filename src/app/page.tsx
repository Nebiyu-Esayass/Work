import Link from "next/link";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { isPublicSubmissionsEnabled } from "@/lib/security";

export default function HomePage() {
  const submissionsEnabled = isPublicSubmissionsEnabled();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />

      <main id="main-content" className="container mx-auto px-4 py-12">
        <section className="mx-auto max-w-4xl">
          <div className="mb-8 inline-flex items-center rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
            {submissionsEnabled
              ? "Applications Open"
              : "Applications Currently Paused (Pre-Launch Mode)"}
          </div>

          <h1 className="mb-4 text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
            Canada Work Opportunity Portal
          </h1>
          <p className="mb-8 max-w-2xl text-lg text-muted-foreground">
            Submit your work opportunity inquiry securely. Our intake process
            collects only the contact and qualification details needed to review
            your interest.
          </p>

          <div className="mb-12 flex flex-wrap gap-4">
            <Link
              href="/application"
              className="rounded-md bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            >
              Go to Application Form
            </Link>
            <Link
              href="/login"
              className="rounded-md border border-border bg-card px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
            >
              Administrator Sign In
            </Link>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <div className="rounded-lg border border-border bg-card p-6">
              <h2 className="mb-2 text-base font-semibold">
                Data Minimization
              </h2>
              <p className="text-sm text-muted-foreground">
                We do not request passport numbers, national IDs, residential
                street addresses, or document uploads during initial intake.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-card p-6">
              <h2 className="mb-2 text-base font-semibold">
                Server-Side Protection
              </h2>
              <p className="text-sm text-muted-foreground">
                All submissions are validated on the server with Zod, protected
                by PostgreSQL-backed rate limits, and stored over TLS.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-card p-6">
              <h2 className="mb-2 text-base font-semibold">
                Explicit Consent &amp; Audit
              </h2>
              <p className="text-sm text-muted-foreground">
                Every application records your consent version and timestamp,
                with restricted administrator access and full audit logging.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
