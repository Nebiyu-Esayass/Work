import { z } from "zod";
import { APPLICATION_STATUSES } from "@drizzle/schema";

export const APPLICATION_TYPES = [
  "skilled-worker",
  "seasonal-agriculture",
  "healthcare",
  "hospitality",
  "trades",
  "general",
] as const;

export const APPLICATION_TYPE_LABELS: Record<
  (typeof APPLICATION_TYPES)[number],
  string
> = {
  "skilled-worker": "Skilled Worker",
  "seasonal-agriculture": "Seasonal Agriculture",
  healthcare: "Healthcare Support",
  hospitality: "Hospitality & Food Service",
  trades: "Construction & Trades",
  general: "General Work Inquiry",
};

export const CURRENT_CONSENT_VERSION = "2026-12-v1";

export const applicationSubmissionSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(100, "Full name must be at most 100 characters")
    .regex(
      /^[\p{L}\p{M} .'-]+$/u,
      "Full name can only contain letters, spaces, periods, apostrophes, and hyphens"
    ),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address")
    .max(254, "Email address is too long"),
  phone: z
    .string()
    .trim()
    .min(7, "Phone number must be at least 7 characters")
    .max(25, "Phone number must be at most 25 characters")
    .regex(
      /^\+?[0-9\s\-()]{7,25}$/,
      "Phone number can only contain digits, spaces, parentheses, hyphens, and an optional leading +"
    ),
  applicationType: z.enum(APPLICATION_TYPES, {
    required_error: "Please select an opportunity category",
    invalid_type_error: "Invalid opportunity category",
  }),
  message: z
    .string()
    .trim()
    .min(10, "Please provide at least 10 characters about your background")
    .max(2000, "Message must be at most 2000 characters"),
  consentAccepted: z.literal(true, {
    errorMap: () => ({
      message: "You must accept the privacy and data processing notice",
    }),
  }),
  consentVersion: z
    .string()
    .trim()
    .min(1, "Consent version is required")
    .max(40),
  // Honeypot field: real users leave this empty
  website: z.string().max(0, "Invalid submission").optional().default(""),
});

export const applicationStatusUpdateSchema = z.object({
  status: z.enum(APPLICATION_STATUSES, {
    required_error: "Status is required",
    invalid_type_error: "Invalid status",
  }),
  note: z
    .string()
    .trim()
    .max(500, "Audit note must be at most 500 characters")
    .optional(),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address")
    .min(1, "Email is required"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});

export type ApplicationSubmissionInput = z.infer<
  typeof applicationSubmissionSchema
>;
export type ApplicationStatusUpdateInput = z.infer<
  typeof applicationStatusUpdateSchema
>;
export type LoginInput = z.infer<typeof loginSchema>;
