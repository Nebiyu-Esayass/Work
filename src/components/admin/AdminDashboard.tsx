"use client";

import { useCallback, useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import {
  APPLICATION_TYPE_LABELS,
  type APPLICATION_TYPES,
} from "@/lib/validation";

interface ApplicationRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  applicationType: string;
  message: string;
  consentVersion: string;
  consentAt: string;
  status: "pending" | "reviewed" | "approved" | "rejected";
  createdAt: string;
  updatedAt: string;
}

interface OutboxRecord {
  id: string;
  applicationId: string;
  emailType: string;
  recipientEmail: string;
  deliveryStatus: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
}

interface EventRecord {
  id: string;
  action: string;
  administratorId: string | null;
  details: string | null;
  createdAt: string;
}

interface AdminDashboardProps {
  adminEmail: string;
}

export function AdminDashboard({ adminEmail }: AdminDashboardProps) {
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [outboxFailures, setOutboxFailures] = useState<OutboxRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedDetail, setSelectedDetail] = useState<{
    application: ApplicationRecord;
    events: EventRecord[];
    outbox: OutboxRecord[];
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadApplications = useCallback(async () => {
    setError("");
    try {
      const qs = statusFilter
        ? `?status=${encodeURIComponent(statusFilter)}`
        : "";
      const response = await fetch(`/api/applications${qs}`);
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to load applications");
      }
      const data = await response.json();
      setApplications(data.applications || []);
      setCounts(data.counts || {});
      setOutboxFailures(data.outboxFailures || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load applications"
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  async function inspectApplication(id: string) {
    setError("");
    try {
      const response = await fetch(`/api/applications/${id}`);
      if (!response.ok) throw new Error("Failed to load application details");
      const data = await response.json();
      setSelectedDetail(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load application details"
      );
    }
  }

  async function updateStatus(id: string, status: string) {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/applications/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Failed to update status");
      }
      setNotice(
        data.emailDelivered
          ? `Status updated to "${status}" and notification sent.`
          : `Status updated to "${status}". Notification queued in outbox.`
      );
      await loadApplications();
      if (selectedDetail?.application.id === id) {
        await inspectApplication(id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteApplication(id: string, fullName: string) {
    if (
      !window.confirm(
        `Permanently delete the application for "${fullName}" and its audit/outbox records?`
      )
    ) {
      return;
    }
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/applications/${id}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Failed to delete application");
      setNotice("Application record deleted.");
      if (selectedDetail?.application.id === id) {
        setSelectedDetail(null);
      }
      await loadApplications();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete application"
      );
    } finally {
      setBusyId(null);
    }
  }

  async function retryOutboxEmail(outboxId: string) {
    setBusyId(outboxId);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/outbox/${outboxId}/retry`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Retry request failed");
      }
      setNotice(
        data.success
          ? "Email notification delivered successfully."
          : `Retry failed: ${data.error || "Unknown error"}`
      );
      await loadApplications();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed");
    } finally {
      setBusyId(null);
    }
  }

  const totalCount =
    (counts.pending || 0) +
    (counts.reviewed || 0) +
    (counts.approved || 0) +
    (counts.rejected || 0);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Administrator Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Signed in as <span className="font-medium">{adminEmail}</span>
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Filter applications by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="reviewed">Reviewed</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>

          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/" })}
            className="rounded-md border border-border bg-card px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Sign Out
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-900"
        >
          {notice}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Total</p>
          <p className="mt-1 text-2xl font-bold">{totalCount}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Pending</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">
            {counts.pending || 0}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Approved</p>
          <p className="mt-1 text-2xl font-bold text-green-600">
            {counts.approved || 0}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            Failed Emails
          </p>
          <p className="mt-1 text-2xl font-bold text-destructive">
            {outboxFailures.length}
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/50">
              <tr>
                <th className="px-4 py-3 font-medium text-muted-foreground">
                  Applicant
                </th>
                <th className="px-4 py-3 font-medium text-muted-foreground">
                  Category
                </th>
                <th className="px-4 py-3 font-medium text-muted-foreground">
                  Contact
                </th>
                <th className="px-4 py-3 font-medium text-muted-foreground">
                  Status
                </th>
                <th className="px-4 py-3 font-medium text-muted-foreground">
                  Submitted
                </th>
                <th className="px-4 py-3 text-right font-medium text-muted-foreground">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-muted-foreground"
                  >
                    Loading applications...
                  </td>
                </tr>
              ) : applications.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-muted-foreground"
                  >
                    No applications found.
                  </td>
                </tr>
              ) : (
                applications.map((app) => {
                  const categoryLabel =
                    app.applicationType in APPLICATION_TYPE_LABELS
                      ? APPLICATION_TYPE_LABELS[
                          app.applicationType as (typeof APPLICATION_TYPES)[number]
                        ]
                      : app.applicationType;

                  return (
                    <tr key={app.id} className="hover:bg-muted/40">
                      <td className="px-4 py-3 font-medium">{app.fullName}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {categoryLabel}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs">{app.email}</div>
                        <div className="text-xs text-muted-foreground">
                          {app.phone}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            app.status === "approved"
                              ? "bg-green-100 text-green-800"
                              : app.status === "rejected"
                                ? "bg-red-100 text-red-800"
                                : app.status === "reviewed"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {app.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(app.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => inspectApplication(app.id)}
                            className="rounded border border-border px-2 py-1 text-xs hover:bg-muted"
                          >
                            Inspect
                          </button>
                          <select
                            aria-label={`Update status for ${app.fullName}`}
                            disabled={busyId === app.id}
                            value={app.status}
                            onChange={(e) =>
                              updateStatus(app.id, e.target.value)
                            }
                            className="rounded border border-input bg-background px-2 py-1 text-xs"
                          >
                            <option value="pending">Pending</option>
                            <option value="reviewed">Reviewed</option>
                            <option value="approved">Approved</option>
                            <option value="rejected">Rejected</option>
                          </select>
                          <button
                            type="button"
                            disabled={busyId === app.id}
                            onClick={() =>
                              deleteApplication(app.id, app.fullName)
                            }
                            className="rounded border border-destructive/40 px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedDetail && (
        <section className="rounded-lg border border-border bg-card p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              Application Detail: {selectedDetail.application.fullName}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDetail(null)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Close
            </button>
          </div>
          <p className="mb-3 whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">
            {selectedDetail.application.message}
          </p>
          <p className="mb-4 text-xs text-muted-foreground">
            Consent: {selectedDetail.application.consentVersion} at{" "}
            {new Date(selectedDetail.application.consentAt).toLocaleString()}
          </p>

          <h3 className="mb-2 text-sm font-semibold">Audit Events</h3>
          {selectedDetail.events.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No administrative actions recorded yet.
            </p>
          ) : (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {selectedDetail.events.map((evt) => (
                <li key={evt.id}>
                  <span className="font-mono">{evt.action}</span> —{" "}
                  {new Date(evt.createdAt).toLocaleString()}
                  {evt.details ? ` (${evt.details})` : ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {outboxFailures.length > 0 && (
        <section className="rounded-lg border border-border bg-card p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold">
            Failed Email Notifications ({outboxFailures.length})
          </h2>
          <div className="space-y-3">
            {outboxFailures.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3 text-xs"
              >
                <div>
                  <div className="font-medium">
                    {item.emailType} → {item.recipientEmail}
                  </div>
                  <div className="text-muted-foreground">
                    Attempts: {item.attempts} | Error:{" "}
                    {item.lastError || "Unknown error"}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => retryOutboxEmail(item.id)}
                  className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {busyId === item.id ? "Retrying..." : "Retry Delivery"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
