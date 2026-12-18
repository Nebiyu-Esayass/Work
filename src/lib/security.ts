import crypto from "crypto";

/**
 * Escapes HTML special characters to prevent markup/script injection in email templates.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Parses the comma-separated ADMIN_EMAILS allowlist into normalized lowercase emails.
 */
export function getAdminAllowlist(
  rawAllowlist: string | undefined = process.env.ADMIN_EMAILS
): Set<string> {
  if (!rawAllowlist) return new Set();
  return new Set(
    rawAllowlist
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Checks whether an email address is explicitly permitted for administrator access.
 */
export function isAdminEmailAllowed(
  email: string | null | undefined,
  rawAllowlist: string | undefined = process.env.ADMIN_EMAILS
): boolean {
  if (!email) return false;
  const allowlist = getAdminAllowlist(rawAllowlist);
  return allowlist.has(email.trim().toLowerCase());
}

/**
 * Cost-control & launch safety switch for public application submissions.
 */
export function isPublicSubmissionsEnabled(
  rawFlag: string | undefined = process.env.PUBLIC_SUBMISSIONS_ENABLED
): boolean {
  return rawFlag?.trim().toLowerCase() === "true";
}

/**
 * Verifies same-origin for state-changing requests (CSRF mitigation).
 * Allows requests with matching Origin or Referer host against Host / AUTH_URL.
 */
export function verifySameOrigin(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");
  const hostHeader =
    request.headers.get("x-forwarded-host") || request.headers.get("host");

  const allowedOrigins = new Set<string>();
  if (hostHeader) {
    const proto = request.headers.get("x-forwarded-proto") || "https";
    allowedOrigins.add(`${proto}://${hostHeader}`.toLowerCase());
    allowedOrigins.add(`http://${hostHeader}`.toLowerCase());
    allowedOrigins.add(`https://${hostHeader}`.toLowerCase());
  }
  if (process.env.AUTH_URL) {
    try {
      allowedOrigins.add(new URL(process.env.AUTH_URL).origin.toLowerCase());
    } catch {
      // Ignore malformed AUTH_URL
    }
  }

  if (allowedOrigins.size === 0) {
    return false;
  }

  if (originHeader) {
    try {
      return allowedOrigins.has(new URL(originHeader).origin.toLowerCase());
    } catch {
      return false;
    }
  }

  if (refererHeader) {
    try {
      return allowedOrigins.has(new URL(refererHeader).origin.toLowerCase());
    } catch {
      return false;
    }
  }

  // Non-browser API clients without Origin/Referer are rejected for browser state mutations
  return false;
}

/**
 * Produces a privacy-preserving SHA-256 hash of a client identity for rate limiting.
 */
export function hashRateLimitIdentity(
  operation: string,
  identity: string
): string {
  const secretSalt = process.env.AUTH_SECRET || "canada-work-opportunity-rl";
  const digest = crypto
    .createHmac("sha256", secretSalt)
    .update(`${operation}:${identity}`)
    .digest("hex");
  return `${operation}:${digest}`;
}
