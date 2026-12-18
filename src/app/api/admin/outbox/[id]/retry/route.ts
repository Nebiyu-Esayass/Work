import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { applicationEvents, applications, emailOutbox } from "@drizzle/schema";
import { requireAdminSession } from "@/lib/auth";
import { getRuntimeDb } from "@/lib/db";
import {
  type ApprovedEmailTemplate,
  sendOutboxNotification,
} from "@/lib/email";
import { verifySameOrigin } from "@/lib/security";

const idSchema = z.string().uuid("Invalid outbox record ID");

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAdminSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!verifySameOrigin(request)) {
      return NextResponse.json(
        { error: "Invalid request origin" },
        { status: 403 }
      );
    }

    const { id } = await params;
    const parsedId = idSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: "Invalid outbox record ID" },
        { status: 400 }
      );
    }

    const db = getRuntimeDb();
    const [outboxRecord] = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.id, parsedId.data))
      .limit(1);

    if (!outboxRecord) {
      return NextResponse.json(
        { error: "Outbox record not found" },
        { status: 404 }
      );
    }

    const [application] = await db
      .select()
      .from(applications)
      .where(eq(applications.id, outboxRecord.applicationId))
      .limit(1);

    if (!application) {
      return NextResponse.json(
        { error: "Associated application not found" },
        { status: 404 }
      );
    }

    const template: ApprovedEmailTemplate =
      outboxRecord.emailType === "application-status-update"
        ? "application-status-update"
        : "application-submitted";

    const result = await sendOutboxNotification({
      outboxId: outboxRecord.id,
      template,
      to: outboxRecord.recipientEmail,
      data: {
        fullName: application.fullName,
        applicationId: application.id,
        applicationType: application.applicationType,
        status: application.status,
      },
      useSubmitRole: false,
    });

    await db.insert(applicationEvents).values({
      applicationId: application.id,
      action: result.delivered ? "email_retry_succeeded" : "email_retry_failed",
      administratorId: session.user!.id!,
      details: result.error ? result.error.slice(0, 250) : null,
    });

    return NextResponse.json({
      success: result.delivered,
      deliveryStatus: result.delivered ? "sent" : "failed",
      error: result.error,
    });
  } catch (err) {
    console.error("Outbox retry error:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
