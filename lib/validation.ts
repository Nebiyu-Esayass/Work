import { z } from 'zod';

/**
 * Zod server-side validation schemas.
 *
 * Browser-side validation alone is insufficient — attackers can bypass it.
 * Every submission is validated here on the server before being processed.
 */

export const applicationSchema = z.object({
  fullName: z
    .string({ required_error: 'Full name is required.' })
    .min(2, 'Full name must be at least 2 characters.')
    .max(100, 'Full name must be at most 100 characters.')
    .trim(),
  email: z
    .string({ required_error: 'Email is required.' })
    .email('Invalid email address.')
    .trim()
    .toLowerCase(),
  phone: z
    .string({ required_error: 'Phone number is required.' })
    .regex(
      /^\+?[1-9]\d{1,14}$/,
      'Phone must be a valid international format (e.g. +14165550123).'
    )
    .trim(),
  message: z
    .string()
    .max(2000, 'Message must be at most 2000 characters.')
    .optional()
    .trim(),
  applicationType: z.enum(
    ['full-time', 'part-time', 'contract', 'internship'],
    { required_error: 'Application type is required.', invalid_type_error: 'Invalid application type.' }
  ),
  consent: z
    .boolean()
    .refine((val) => val === true, {
      message: 'You must consent to the processing of your application.',
    }),
});

export type ApplicationInput = z.infer<typeof applicationSchema>;

export const loginSchema = z.object({
  email: z.string().email('Invalid email address.').trim().toLowerCase(),
  password: z.string().min(1, 'Password is required.'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  fullName: z.string().min(2).max(100).trim(),
  email: z.string().email('Invalid email address.').trim().toLowerCase(),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters.')
    .max(128, 'Password must be at most 128 characters.'),
  role: z.enum(['applicant', 'admin']).default('applicant'),
});

export type RegisterInput = z.infer<typeof registerSchema>;

/**
 * Validate request body against a Zod schema.
 * Returns { success, data } or { success, error } with a formatted message.
 */
export function validateBody<T extends z.ZodTypeAny>(
  schema: T,
  body: unknown
): { success: true; data: z.infer<T> } | { success: false; error: string } {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    return { success: false, error: `Invalid input: ${issues}` };
  }
  return { success: true, data: result.data };
}
