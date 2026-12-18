import { SiteHeader } from "@/components/layout/SiteHeader";
import { ApplicationForm } from "@/components/forms/ApplicationForm";
import { isPublicSubmissionsEnabled } from "@/lib/security";

export const dynamic = "force-dynamic";

export default function ApplicationPage() {
  const submissionsEnabled = isPublicSubmissionsEnabled();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />

      <main id="main-content" className="container mx-auto px-4 py-10">
        <div className="mx-auto max-w-2xl">
          <h1 className="mb-2 text-3xl font-bold tracking-tight">
            Work Opportunity Application
          </h1>
          <p className="mb-8 text-sm text-muted-foreground">
            Complete the form below to register your interest. Only essential
            contact and background details are collected.
          </p>

          <ApplicationForm submissionsEnabled={submissionsEnabled} />
        </div>
      </main>
    </div>
  );
}
