import { sql, lt } from "drizzle-orm";
import { rateLimitBuckets } from "@drizzle/schema";
import { getSubmitDb, isDatabaseConfigured } from "./db";
import { hashRateLimitIdentity } from "./security";

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export const RATE_LIMIT_POLICIES = {
  "application-submission": {
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 5, // 5 per hour per identity
  },
  "login-attempt": {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 5, // 5 per 15 minutes
  },
  "password-reset": {
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 3, // 3 per hour
  },
  "general-api": {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 60, // 60 per minute per identity
  },
} as const satisfies Record<string, RateLimitConfig>;

export type RateLimitOperation = keyof typeof RATE_LIMIT_POLICIES;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetTime: number;
}

/**
 * Extracts a client identity string from trusted proxy headers.
 */
export function getRequestIdentity(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const vercelIp = request.headers.get("x-vercel-forwarded-for");
  const userAgent = (request.headers.get("user-agent") || "unknown").slice(
    0,
    120
  );

  const ip =
    vercelIp?.split(",")[0]?.trim() ||
    forwardedFor?.split(",")[0]?.trim() ||
    realIp?.trim() ||
    "unknown";

  return `${ip}:${userAgent}`;
}

/**
 * Enforces PostgreSQL-backed sliding/fixed window rate limiting via `rate_limit_buckets`.
 * Uses atomic upsert to prevent race conditions and stores only HMAC-SHA256 identifier hashes.
 */
export async function checkRateLimit(
  operation: RateLimitOperation,
  identity: string
): Promise<RateLimitResult> {
  const policy = RATE_LIMIT_POLICIES[operation];
  const now = new Date();
  const windowSeconds = Math.floor(policy.windowMs / 1000);

  if (!isDatabaseConfigured()) {
    // Allow build/test execution when no DB URL is configured; production always configures DB.
    return {
      allowed: true,
      remaining: policy.maxRequests - 1,
      resetTime: now.getTime() + policy.windowMs,
    };
  }

  const db = getSubmitDb();
  const identifierHash = hashRateLimitIdentity(operation, identity);
  const windowCutoff = new Date(now.getTime() - policy.windowMs);

  const result = await db
    .insert(rateLimitBuckets)
    .values({
      identifierHash,
      requestCount: 1,
      windowStart: now,
    })
    .onConflictDoUpdate({
      target: rateLimitBuckets.identifierHash,
      set: {
        requestCount: sql`CASE
          WHEN ${rateLimitBuckets.windowStart} <= ${windowCutoff} THEN 1
          ELSE ${rateLimitBuckets.requestCount} + 1
        END`,
        windowStart: sql`CASE
          WHEN ${rateLimitBuckets.windowStart} <= ${windowCutoff} THEN ${now}
          ELSE ${rateLimitBuckets.windowStart}
        END`,
      },
    })
    .returning({
      requestCount: rateLimitBuckets.requestCount,
      windowStart: rateLimitBuckets.windowStart,
    });

  const bucket = result[0];
  const resetTime = bucket.windowStart.getTime() + windowSeconds * 1000;
  const allowed = bucket.requestCount <= policy.maxRequests;
  const remaining = Math.max(0, policy.maxRequests - bucket.requestCount);

  // Opportunistically clean up expired buckets (roughly 5% of checks) to conserve Neon free-tier storage
  if (Math.random() < 0.05) {
    const staleCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    db.delete(rateLimitBuckets)
      .where(lt(rateLimitBuckets.windowStart, staleCutoff))
      .catch(() => {});
  }

  return { allowed, remaining, resetTime };
}
