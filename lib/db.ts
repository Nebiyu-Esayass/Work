import { neon } from '@neondatabase/serverless';

/**
 * Neon PostgreSQL connection.
 *
 * Security notes:
 * - DATABASE_URL must never be exposed to the frontend. It is read only on the server.
 * - This file is imported only by server-side code (routes, server actions).
 * - Use parameterized queries everywhere (never string concatenation).
 * - Application DB role should have restricted permissions (INSERT/SELECT/UPDATE only
 *   on its own tables; no DDL, no access to other schemas).
 */
const sql = neon(process.env.DATABASE_URL);

export { sql };

/**
 * Run a parameterized query. Use this for all database access.
 *
 * @example
 * const users = await query`SELECT * FROM users WHERE email = ${email}`;
 */
export async function query<T = unknown>(
  strings: TemplateStringsArray,
  ...values: unknown[]
): Promise<T[]> {
  return sql(strings, ...values);
}
