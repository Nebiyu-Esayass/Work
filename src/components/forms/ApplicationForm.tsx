"use client";

import { useState } from "react";
import {
  APPLICATION_TYPES,
  APPLICATION_TYPE_LABELS,
  CURRENT_CONSENT_VERSION,
  applicationSubmissionSchema,
} from "@/lib/validation";

interface ApplicationFormProps {
  submissionsEnabled: boolean;
}

const INITIAL_STATE = {
  fullName: "",
  email: "",
  phone: "",
  applicationType: "",
  message: "",
  consentAccepted: false,
  website: "",
};

export function ApplicationForm({ submissionsEnabled }: ApplicationFormProps) {
  const [formData, setFormData] = useState(INITIAL_STATE);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const [referenceId, setReferenceId] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!submissionsEnabled) return;

    setStatus("idle");
    setStatusMessage("");
    setReferenceId(null);

    const payload = {
      ...formData,
      consentVersion: CURRENT_CONSENT_VERSION,
    };

    const parsed = applicationSubmissionSchema.safeParse(payload);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] || "form");
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setStatus("error");
      setStatusMessage("Please review the highlighted fields below.");
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      const response = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (data.fieldErrors && typeof data.fieldErrors === "object") {
          const serverErrors: Record<string, string> = {};
          for (const [k, msgs] of Object.entries(data.fieldErrors)) {
            if (Array.isArray(msgs) && msgs[0]) {
              serverErrors[k] = String(msgs[0]);
            }
          }
          setFieldErrors(serverErrors);
        }
        throw new Error(data.error || "Unable to submit application.");
      }

      setStatus("success");
      setReferenceId(data.id || null);
      setStatusMessage(
        data.emailDelivered
          ? "Your application has been submitted and a confirmation email has been sent."
          : "Your application has been securely saved. Email confirmation is queued for follow-up."
      );
      setFormData(INITIAL_STATE);
    } catch (err) {
      setStatus("error");
      setStatusMessage(
        err instanceof Error
          ? err.message
          : "Submission failed. Please try again later."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {!submissionsEnabled && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <strong>Submissions Temporarily Paused:</strong> Public application
          submissions are currently disabled while verification checks are
          underway. Please check back soon.
        </div>
      )}

      {status === "success" && (
        <div
          role="status"
          className="rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-900"
        >
          <p className="font-semibold">Application Received</p>
          <p className="mt-1">{statusMessage}</p>
          {referenceId && (
            <p className="mt-2 font-mono text-xs">
              Reference ID: {referenceId}
            </p>
          )}
        </div>
      )}

      {status === "error" && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {statusMessage}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-6 rounded-lg border border-border bg-card p-6 shadow-sm"
      >
        {/* Honeypot field for automated spam mitigation */}
        <div aria-hidden="true" className="sr-only">
          <label htmlFor="website">Website</label>
          <input
            id="website"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={formData.website}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, website: e.target.value }))
            }
          />
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="fullName" className="block text-sm font-medium">
              Full Name <span className="text-destructive">*</span>
            </label>
            <input
              id="fullName"
              name="fullName"
              type="text"
              required
              maxLength={100}
              autoComplete="name"
              disabled={!submissionsEnabled || submitting}
              value={formData.fullName}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, fullName: e.target.value }))
              }
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
            />
            {fieldErrors.fullName && (
              <p className="text-xs text-destructive">{fieldErrors.fullName}</p>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="email" className="block text-sm font-medium">
              Email Address <span className="text-destructive">*</span>
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              disabled={!submissionsEnabled || submitting}
              value={formData.email}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, email: e.target.value }))
              }
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
            />
            {fieldErrors.email && (
              <p className="text-xs text-destructive">{fieldErrors.email}</p>
            )}
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="phone" className="block text-sm font-medium">
              Phone Number <span className="text-destructive">*</span>
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              required
              maxLength={25}
              autoComplete="tel"
              placeholder="+1 555 123 4567"
              disabled={!submissionsEnabled || submitting}
              value={formData.phone}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, phone: e.target.value }))
              }
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
            />
            {fieldErrors.phone && (
              <p className="text-xs text-destructive">{fieldErrors.phone}</p>
            )}
          </div>

          <div className="space-y-2">
            <label
              htmlFor="applicationType"
              className="block text-sm font-medium"
            >
              Opportunity Category <span className="text-destructive">*</span>
            </label>
            <select
              id="applicationType"
              name="applicationType"
              required
              disabled={!submissionsEnabled || submitting}
              value={formData.applicationType}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  applicationType: e.target.value,
                }))
              }
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
            >
              <option value="">Select a category</option>
              {APPLICATION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {APPLICATION_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
            {fieldErrors.applicationType && (
              <p className="text-xs text-destructive">
                {fieldErrors.applicationType}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="message" className="block text-sm font-medium">
            Background &amp; Work Experience Summary{" "}
            <span className="text-destructive">*</span>
          </label>
          <textarea
            id="message"
            name="message"
            rows={5}
            required
            maxLength={2000}
            disabled={!submissionsEnabled || submitting}
            placeholder="Briefly describe your trade, skills, years of experience, and availability. Do not include passport numbers, national IDs, or street addresses."
            value={formData.message}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, message: e.target.value }))
            }
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>
              Please do not include passport numbers, national IDs, or exact
              street addresses.
            </span>
            <span>{formData.message.length}/2000</span>
          </div>
          {fieldErrors.message && (
            <p className="text-xs text-destructive">{fieldErrors.message}</p>
          )}
        </div>

        <div className="rounded-md border border-border bg-muted/40 p-4">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              name="consentAccepted"
              disabled={!submissionsEnabled || submitting}
              checked={formData.consentAccepted}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  consentAccepted: e.target.checked,
                }))
              }
              className="mt-1 h-4 w-4 rounded border-input"
            />
            <span className="text-muted-foreground">
              I consent to Canada Work Opportunity storing and reviewing the
              information provided above to process my work inquiry (Consent
              version{" "}
              <code className="font-mono text-xs">
                {CURRENT_CONSENT_VERSION}
              </code>
              ).
            </span>
          </label>
          {fieldErrors.consentAccepted && (
            <p className="mt-2 text-xs text-destructive">
              {fieldErrors.consentAccepted}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={!submissionsEnabled || submitting}
          className="w-full rounded-md bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? "Submitting..." : "Submit Application"}
        </button>
      </form>
    </div>
  );
}
