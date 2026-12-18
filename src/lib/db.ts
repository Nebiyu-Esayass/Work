import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { desc, eq, sql } from "drizzle-orm";
import * as schema from "@drizzle/schema";

export type AppDatabase = NeonHttpDatabase<typeof schema>;

let runtimeDbInstance: AppDatabase | null = null;
let submitDbInstance: AppDatabase | null = null;

function createNeonDrizzle(connectionString: string | undefined): AppDatabase {
  if (!connectionString) {
    throw new Error(
      "Database connection string is not configured in environment variables."
    );
  }
  const client = neon(connectionString);
  return drizzle(client, { schema });
}

/**
 * Returns the Drizzle client for administrative & authenticated runtime operations (`app_runtime` role).
 */
export function getRuntimeDb(): AppDatabase {
  if (!runtimeDbInstance) {
    runtimeDbInstance = createNeonDrizzle(process.env.DATABASE_URL);
  }
  return runtimeDbInstance;
}

/**
 * Returns the Drizzle client for restricted public application submissions (`app_submit` role).
 * Falls back to DATABASE_URL only if DATABASE_URL_SUBMIT is unset.
 */
export function getSubmitDb(): AppDatabase {
  if (!submitDbInstance) {
    submitDbInstance = createNeonDrizzle(
      process.env.DATABASE_URL_SUBMIT || process.env.DATABASE_URL
    );
  }
  return submitDbInstance;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL || process.env.DATABASE_URL_SUBMIT);
}

export async function createApplicationWithOutbox(input: {
  fullName: string;
  email: string;
  phone: string;
  applicationType: string;
  message: string;
  consentVersion: string;
  consentAt: Date;
}): Promise<{ applicationId: string; outboxId: string }> {
  const submitDb = getSubmitDb();
  const applicationId = crypto.randomUUID();
  const outboxId = crypto.randomUUID();

  // Atomic HTTP batch transaction using restricted `app_submit` role (no SELECT on applications needed)
  await submitDb.batch([
    submitDb.insert(schema.applications).values({
      id: applicationId,
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      applicationType: input.applicationType,
      message: input.message,
      consentVersion: input.consentVersion,
      consentAt: input.consentAt,
      status: "pending",
    }),
    submitDb.insert(schema.emailOutbox).values({
      id: outboxId,
      applicationId,
      emailType: "application-submitted",
      recipientEmail: input.email,
      deliveryStatus: "pending",
      attempts: 0,
    }),
  ]);

  return { applicationId, outboxId };
}

export async function listApplications(params: {
  status?: schema.ApplicationStatus;
  limit?: number;
  offset?: number;
}) {
  const db = getRuntimeDb();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);

  if (params.status) {
    return db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.status, params.status))
      .orderBy(desc(schema.applications.createdAt))
      .limit(limit)
      .offset(offset);
  }

  return db
    .select()
    .from(schema.applications)
    .orderBy(desc(schema.applications.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function getApplicationDetail(id: string) {
  const db = getRuntimeDb();
  const [application] = await db
    .select()
    .from(schema.applications)
    .where(eq(schema.applications.id, id))
    .limit(1);

  if (!application) return null;

  const events = await db
    .select()
    .from(schema.applicationEvents)
    .where(eq(schema.applicationEvents.applicationId, id))
    .orderBy(desc(schema.applicationEvents.createdAt));

  const outbox = await db
    .select()
    .from(schema.emailOutbox)
    .where(eq(schema.emailOutbox.applicationId, id))
    .orderBy(desc(schema.emailOutbox.createdAt));

  return { application, events, outbox };
}

export async function getApplicationStatusCounts(): Promise<
  Record<string, number>
> {
  const db = getRuntimeDb();
  const rows = await db
    .select({
      status: schema.applications.status,
      count: sql<number>`count(*)::int`,
    })
    .from(schema.applications)
    .groupBy(schema.applications.status);

  const counts: Record<string, number> = {
    pending: 0,
    reviewed: 0,
    approved: 0,
    rejected: 0,
  };
  for (const row of rows) {
    counts[row.status] = Number(row.count);
  }
  return counts;
}

export async function listRecentOutboxFailures(limit: number = 25) {
  const db = getRuntimeDb();
  return db
    .select()
    .from(schema.emailOutbox)
    .where(eq(schema.emailOutbox.deliveryStatus, "failed"))
    .orderBy(desc(schema.emailOutbox.createdAt))
    .limit(limit);
}

export async function updateApplicationStatusWithAudit(params: {
  id: string;
  status: schema.ApplicationStatus;
  administratorId: string;
  note?: string;
}) {
  const db = getRuntimeDb();
  const [existing] = await db
    .select()
    .from(schema.applications)
    .where(eq(schema.applications.id, params.id))
    .limit(1);

  if (!existing) return null;

  const outboxId = crypto.randomUUID();
  const now = new Date();
  const action = `status_changed:${existing.status}->${params.status}`;

  await db.batch([
    db
      .update(schema.applications)
      .set({ status: params.status, updatedAt: now })
      .where(eq(schema.applications.id, params.id)),
    db.insert(schema.applicationEvents).values({
      applicationId: params.id,
      action,
      administratorId: params.administratorId,
      details: params.note || null,
    }),
    db.insert(schema.emailOutbox).values({
      id: outboxId,
      applicationId: params.id,
      emailType: "application-status-update",
      recipientEmail: existing.email,
      deliveryStatus: "pending",
      attempts: 0,
    }),
  ]);

  return {
    application: { ...existing, status: params.status, updatedAt: now },
    outboxId,
  };
}

export async function deleteApplicationById(id: string): Promise<boolean> {
  const db = getRuntimeDb();
  const deleted = await db
    .delete(schema.applications)
    .where(eq(schema.applications.id, id))
    .returning({ id: schema.applications.id });
  return deleted.length > 0;
}

export async function findUserByEmail(email: string) {
  const db = getRuntimeDb();
  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email.toLowerCase()))
    .limit(1);
  return user ?? null;
}

export async function markOutboxResult(params: {
  outboxId: string;
  status: "sent" | "failed";
  errorMessage?: string;
  useSubmitRole?: boolean;
}) {
  const targetDb = params.useSubmitRole ? getSubmitDb() : getRuntimeDb();
  const now = new Date();
  await targetDb
    .update(schema.emailOutbox)
    .set({
      deliveryStatus: params.status,
      attempts: sql`${schema.emailOutbox.attempts} + 1`,
      lastError: params.errorMessage ? params.errorMessage.slice(0, 500) : null,
      sentAt: params.status === "sent" ? now : null,
      updatedAt: now,
    })
    .where(eq(schema.emailOutbox.id, params.outboxId));
}
