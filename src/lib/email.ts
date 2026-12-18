import { Resend } from "resend";
import { markOutboxResult } from "./db";
import { escapeHtml } from "./security";
import { APPLICATION_TYPE_LABELS, type APPLICATION_TYPES } from "./validation";

export type ApprovedEmailTemplate =
  | "application-submitted"
  | "application-status-update";

export interface SendOutboxEmailParams {
  outboxId: string;
  template: ApprovedEmailTemplate;
  to: string;
  data: {
    fullName: string;
    applicationId: string;
    applicationType?: string;
    status?: string;
  };
  useSubmitRole?: boolean;
}

function getResendConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim();
  return { apiKey, fromEmail };
}

export function renderEmailTemplate(
  template: ApprovedEmailTemplate,
  data: SendOutboxEmailParams["data"]
): { subject: string; html: string } {
  const safeName = escapeHtml(data.fullName || "Applicant");
  const safeId = escapeHtml(data.applicationId);

  if (template === "application-submitted") {
    const typeLabel =
      data.applicationType &&
      data.applicationType in APPLICATION_TYPE_LABELS
        ? APPLICATION_TYPE_LABELS[
            data.applicationType as (typeof APPLICATION_TYPES)[number]
          ]
        : data.applicationType || "General";

    return {
      subject: "Application Received - Canada Work Opportunity",
      html: `
        <div style="font-family: system-ui, -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #111827;">
          <h2 style="margin-top: 0;">Application Received</h2>
          <p>Dear ${safeName},</p>
          <p>Thank you for submitting your application to <strong>Canada Work Opportunity</strong>.</p>
          <p><strong>Reference ID:</strong> ${safeId}<br />
          <strong>Category:</strong> ${escapeHtml(typeLabel)}</p>
          <p>Your submission has been securely recorded and will be reviewed by our team.</p>
          <hr style="margin: 24px 0; border: none; border-top: 1px solid #e5e7eb;" />
          <p style="color: #6b7280; font-size: 13px;">This is an automated notification. Please do not reply directly to this message.</p>
        </div>
      `,
    };
  }

  const safeStatus = escapeHtml(data.status || "updated");
  return {
    subject: "Application Status Update - Canada Work Opportunity",
    html: `
      <div style="font-family: system-ui, -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin-top: 0;">Application Status Update</h2>
        <p>Dear ${safeName},</p>
        <p>The status of your Canada Work Opportunity application (Reference ID: <strong>${safeId}</strong>) has been updated to: <strong>${safeStatus}</strong>.</p>
        <hr style="margin: 24px 0; border: none; border-top: 1px solid #e5e7eb;" />
        <p style="color: #6b7280; font-size: 13px;">This is an automated notification. Please do not reply directly to this message.</p>
      </div>
    `,
  };
}

export async function sendOutboxNotification(
  params: SendOutboxEmailParams
): Promise<{ delivered: boolean; error?: string }> {
  const { apiKey, fromEmail } = getResendConfig();

  if (!apiKey || !fromEmail) {
    const msg =
      "Resend email delivery is not configured (missing RESEND_API_KEY or RESEND_FROM_EMAIL).";
    await markOutboxResult({
      outboxId: params.outboxId,
      status: "failed",
      errorMessage: msg,
      useSubmitRole: params.useSubmitRole,
    }).catch(() => {});
    return { delivered: false, error: msg };
  }

  const { subject, html } = renderEmailTemplate(params.template, params.data);

  try {
    const resend = new Resend(apiKey);
    const response = await resend.emails.send({
      from: fromEmail,
      to: params.to,
      subject,
      html,
    });

    if (response.error) {
      const errMsg = response.error.message || "Resend API returned an error.";
      await markOutboxResult({
        outboxId: params.outboxId,
        status: "failed",
        errorMessage: errMsg,
        useSubmitRole: params.useSubmitRole,
      });
      return { delivered: false, error: errMsg };
    }

    await markOutboxResult({
      outboxId: params.outboxId,
      status: "sent",
      useSubmitRole: params.useSubmitRole,
    });
    return { delivered: true };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : "Unexpected email delivery error.";
    await markOutboxResult({
      outboxId: params.outboxId,
      status: "failed",
      errorMessage: errMsg,
      useSubmitRole: params.useSubmitRole,
    }).catch(() => {});
    return { delivered: false, error: errMsg };
  }
}
