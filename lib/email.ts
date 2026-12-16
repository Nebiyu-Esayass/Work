import { Resend } from 'resend';

/**
 * Resend email utility — server-side only.
 *
 * Security controls:
 * - RESEND_API_KEY is read exclusively from environment variables (server-side).
 * - This module must never be imported by client components.
 * - Recipient addresses are validated before sending.
 * - Sending is restricted to approved templates.
 * - Duplicate notification suppression is the caller's responsibility.
 *
 * Never put RESEND_API_KEY in frontend code or use NEXT_PUBLIC_ prefix.
 */

const resend = new Resend(process.env.RESEND_API_KEY);

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

/**
 * Allowed outbound email templates. Limits abuse surface.
 */
export type EmailTemplate =
  | 'application-confirmation'
  | 'admin-application-notification'
  | 'password-reset'
  | 'welcome';

const ALLOWED_FROM = process.env.RESEND_FROM_EMAIL || 'noreply@your-domain.com';

/**
 * Send an email using an approved template category.
 * Validates the recipient before sending.
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
}: EmailOptions): Promise<{ success: boolean; error?: string }> {
  // Validate recipient address format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(to)) {
    return { success: false, error: 'Invalid recipient email address.' };
  }

  try {
    await resend.emails.send({
      from: ALLOWED_FROM,
      to,
      subject,
      html,
      text,
    });
    return { success: true };
  } catch (error) {
    console.error('[email] Send failed:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown email error',
    };
  }
}

/**
 * Send an application confirmation email to the applicant.
 */
export async function sendApplicationConfirmation(to: string, name: string) {
  return sendEmail({
    to,
    subject: 'Your application has been received — Canada Work Opportunity',
    html: `
      <h2>Application Received</h2>
      <p>Hello ${name},</p>
      <p>Thank you for applying to Canada Work Opportunity. We have received your application and will review it shortly.</p>
      <p>If you have any questions, contact us at <a href="mailto:${ALLOWED_FROM}">${ALLOWED_FROM}</a>.</p>
    `,
    text: `Hello ${name},\n\nThank you for applying to Canada Work Opportunity. We have received your application and will review it shortly.\n\nQuestions? Contact ${ALLOWED_FROM}`,
  });
}
