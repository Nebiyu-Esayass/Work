import { NextResponse } from "next/server";
import { z } from "zod";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@drizzle/schema";
import { requireAdminSession } from "@/lib/auth";
import {
  createApplicationWithOutbox,
  getApplicationStatusCounts,
  isDatabaseConfigured,
  listApplications,
  listRecentOutboxFailures,
} from "@/lib/db";
import { sendOutboxNotification } from "@/lib/email";
import { checkRateLimit, getRequestIdentity } from "@/lib/rate-limit";
import {
  isPublicSubmissionsEnabled,
  verifySameOrigin,
} from "@/lib/security";
import { applicationSubmissionSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    // 1. Check launch & cost-control switch
    if (!isPublicSubmissionsEnabled()) {
      return NextResponse.json(
        {
          error:
            "Public application submissions are currently paused. Please check back later.",
        },
        { status: 503 }
      );
    }

    // 2. Verify same-origin (CSRF mitigation)
    if (!verifySameOrigin(request)) {
      return NextResponse.json(
        { error: "Invalid request origin." },
        { status: 403 }
      );
    }

    // 3. Enforce PostgreSQL-backed rate limit
    const identity = getRequestIdentity(request);
    const rateLimit = await checkRateLimit("application-submission", identity);
    if (!rateLimit.allowed) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((rateLimit.resetTime - Date.now()) / 1000)
      );
      return NextResponse.json(
        { error: "Too many submissions. Please try again later." },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSeconds),
          },
        }
      );
    }

    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: "Service is temporarily unavailable." },
        { status: 503 }
      );
    }

    // 4. Parse JSON safely (no file uploads / multipart in v1)
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    // 5. Server-side Zod validation + consent + honeypot check
    const parsed = applicationSubmissionSchema.safeParse(rawBody);
    if (!parsed.success) {
      const honeypotFailed = parsed.error.issues.some((issue) =>
        issue.path.includes("website")
      );
      if (honeypotFailed) {
        return NextResponse.json(
          { error: "Invalid submission." },
          { status: 400 }
        );
      }

      return NextResponse.json(
        {
          error: "Validation failed.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const input = parsed.data;

    // 6. Save application + email outbox atomically via restricted `app_submit` DB role
    const { applicationId, outboxId } = await createApplicationWithOutbox({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      applicationType: input.applicationType,
      message: input.message,
      consentVersion: input.consentVersion,
      consentAt: new Date(),
    });

    // 7. Attempt email delivery; application stays saved even if Resend delivery fails
    const emailResult = await sendOutboxNotification({
      outboxId,
      template: "application-submitted",
      to: input.email,
      data: {
        fullName: input.fullName,
        applicationId,
        applicationType: input.applicationType,
      },
      useSubmitRole: true,
    });

    return NextResponse.json(
      {
        success: true,
        id: applicationId,
        emailDelivered: emailResult.delivered,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Application submission error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json(
      { error: "Unable to process application at this time." },
      { status: 500 }
    );
  }
}

const listQuerySchema = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function GET(request: Request) {
  try {
    const session = await requireAdminSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const identity = getRequestIdentity(request);
    const rateLimit = await checkRateLimit("general-api", identity);
    if (!rateLimit.allowed) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const { searchParams } = new URL(request.url);
    const parsedQuery = listQuerySchema.safeParse({
      status: searchParams.get("status") || undefined,
      limit: searchParams.get("limit") || undefined,
      offset: searchParams.get("offset") || undefined,
    });

    if (!parsedQuery.success) {
      return NextResponse.json(
        { error: "Invalid query parameters" },
        { status: 400 }
      );
    }

    const { status, limit, offset } = parsedQuery.data;
    const [applications, counts, outboxFailures] = await Promise.all([
      listApplications({
        status: status as ApplicationStatus | undefined,
        limit,
        offset,
      }),
      getApplicationStatusCounts(),
      listRecentOutboxFailures(25),
    ]);

    return NextResponse.json({
      applications,
      counts,
      outboxFailures,
    });
  } catch (err) {
    console.error("Fetch applications error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
