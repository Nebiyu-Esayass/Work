/**
 * In-memory server-side rate limiter.
 *
 * Suitable for a single Vercel function deployment. For multi-region / multi-instance
 * production, replace this store with Redis (e.g. Upstash Redis) keyed by the same
 * identifiers. Do NOT rely exclusively on IP addresses — combine with a trusted
 * server-side identity signal (session user id) where available.
 *
 * Limits (initial policy, tune based on observed traffic):
 *  - Application submission: 5 per hour per identity
 *  - Login attempts:         5 per 15 minutes per identity
 *  - Password reset:         3 per hour per identity
 *  - General API requests:   60 per minute per identity
 */

interface Window {
  count: number;
  resetAt: number;
}

const stores = new Map<string, Window>();

function nowMs(): number {
  return Date.now();
}

/**
 * Check and record a request against a rate limit.
 *
 * @param key        Unique identifier for the rate-limit bucket (e.g. `apply:userId` or `login:ip`).
 * @param maxRequests Max number of requests allowed in the window.
 * @param windowMs    Window length in milliseconds.
 * @returns { allowed, remaining, resetAt } — allowed is false when the limit is exceeded.
 */
export function rateLimit({
  key,
  maxRequests,
  windowMs,
}: {
  key: string;
  maxRequests: number;
  windowMs: number;
}): { allowed: boolean; remaining: number; resetAt: number } {
  const now = nowMs();
  const entry = stores.get(key);

  if (!entry || now >= entry.resetAt) {
    // Start a new window
    stores.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: maxRequests - 1,
      resetAt: now + windowMs,
    };
  }

  if (entry.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: entry.resetAt,
    };
  }

  entry.count += 1;
  return {
    allowed: true,
    remaining: maxRequests - entry.count,
    resetAt: entry.resetAt,
  };
}

/**
 * Convenience presets matching the recommended initial policy.
 */
export const applyRateLimit = (key: string) =>
  rateLimit({ key, maxRequests: 5, windowMs: 60 * 60 * 1000 }); // 5/hour

export const loginRateLimit = (key: string) =>
  rateLimit({ key, maxRequests: 5, windowMs: 15 * 60 * 1000 }); // 5/15min

export const resetRateLimit = (key: string) =>
  rateLimit({ key, maxRequests: 3, windowMs: 60 * 60 * 1000 }); // 3/hour

export const generalRateLimit = (key: string) =>
  rateLimit({ key, maxRequests: 60, windowMs: 60 * 1000 }); // 60/min
