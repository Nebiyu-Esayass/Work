// Server-side authentication/authorization decisions for the Edge Functions.
//
// The actual JWT signature/expiry verification is always delegated to Supabase
// Auth via getUser(). These helpers only decide what to do with the verified
// result, so they can be unit-tested with a mocked Auth client without turning
// token verification into local, untrusted JWT decoding.

import { isAdministratorUser } from "./security.mjs";

/**
 * @typedef {object} SubmissionRowInput
 * @property {Record<string, unknown>} submission
 * @property {string} userId
 * @property {string|null} [photoPath]
 * @property {string|null} [photoFileName]
 */

/**
 * @typedef {object} AuditEntryInput
 * @property {string} adminUserId
 * @property {string|number|null} [applicationId]
 * @property {string|null} [storagePath]
 * @property {string} outcome
 * @property {string|null} [userAgent]
 */

/**
 * @typedef {object} ResolveAdminUserOptions
 * @property {string} token
 * @property {(jwt: string) => Promise<unknown>} getUser
 * @property {string[]} [adminUserIds]
 * @property {boolean} [requireAal2]
 */

export const deriveSubmissionRateLimitIdentifier = (userId) => {
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new Error("A verified Supabase user ID is required.");
  }
  if (userId.length > 200) {
    throw new Error("Supabase user ID is too long.");
  }
  return `user:${userId}`;
};

export const deriveAdminRateLimitIdentifier = (adminUserId) => {
  if (typeof adminUserId !== "string" || adminUserId.trim() === "") {
    throw new Error("A verified administrator user ID is required.");
  }
  if (adminUserId.length > 200) {
    throw new Error("Administrator user ID is too long.");
  }
  return `admin_photo:${adminUserId}`;
};

export const resolveVerifiedUser = async ({ token, getUser } = {}) => {
  if (typeof token !== "string" || token.trim() === "") {
    return { ok: false, status: 401, error: "Unauthorized." };
  }
  if (typeof getUser !== "function") {
    return { ok: false, status: 500, error: "Authentication is unavailable." };
  }

  let result;
  try {
    result = await getUser(token);
  } catch {
    return { ok: false, status: 401, error: "Unauthorized." };
  }

  const user = result?.data?.user;
  if (result?.error || !user || typeof user.id !== "string" || user.id.trim() === "") {
    return { ok: false, status: 401, error: "Unauthorized." };
  }

  return { ok: true, user };
};

export const isAal2 = (user) => {
  if (!user || typeof user !== "object") {
    return false;
  }
  if (user.aal === "aal2") {
    return true;
  }
  return (
    Array.isArray(user.factors) &&
    user.factors.some((factor) => factor?.status === "verified")
  );
};

export const resolveAdminUser = async (options = {}) => {
  const {
    token,
    getUser,
    adminUserIds = [],
    requireAal2 = false,
  } = /** @type {ResolveAdminUserOptions} */ (options);

  const verified = await resolveVerifiedUser({ token, getUser });
  if (!verified.ok) {
    return verified;
  }

  if (!isAdministratorUser(verified.user, adminUserIds)) {
    return { ok: false, status: 403, error: "Forbidden." };
  }

  if (requireAal2 && !isAal2(verified.user)) {
    // Fail closed. Supabase Auth must surface the assurance level (or a
    // verified factor list) for this option to work; if it does not, the
    // administrator is rejected rather than treated as MFA-verified.
    return { ok: false, status: 403, error: "Forbidden." };
  }

  return verified;
};

const SUBMISSION_FIELDS = [
  "name",
  "gender",
  "birthday",
  "birthplace",
  "region",
  "zone",
  "district",
  "house",
  "phone",
  "identity",
];

// Build the database row from a validated submission and the *verified*
// user ID. Any user_id/sub/identity-like fields inside the request body are
// deliberately ignored: the caller must pass the verified ID separately.
export const buildApplicationRow = (options = {}) => {
  const {
    submission,
    userId,
    photoPath = null,
    photoFileName = null,
  } = /** @type {SubmissionRowInput} */ (options);

  if (!submission || typeof submission !== "object") {
    throw new Error("A validated submission is required.");
  }
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new Error("A verified user ID is required.");
  }

  const row = {
    user_id: userId,
    photo_path: photoPath,
    photo_url: null,
    photo_file_name: photoFileName,
    created_at: new Date().toISOString(),
  };

  for (const field of SUBMISSION_FIELDS) {
    row[field] = submission[field];
  }

  return row;
};

export const buildAuditEntry = (options = {}) => {
  const {
    adminUserId,
    applicationId = null,
    storagePath = null,
    outcome,
    userAgent = null,
  } = /** @type {AuditEntryInput} */ (options);

  if (typeof adminUserId !== "string" || adminUserId.trim() === "") {
    throw new Error("An administrator user ID is required for audit logging.");
  }
  if (typeof outcome !== "string" || outcome.trim() === "") {
    throw new Error("An audit outcome is required.");
  }

  const parsedApplicationId =
    applicationId === null || applicationId === undefined
      ? null
      : /^\d+$/.test(String(applicationId))
        ? Number(applicationId)
        : null;

  return {
    admin_user_id: adminUserId,
    application_id: parsedApplicationId,
    storage_path: storagePath ?? null,
    action: "retrieve_photo",
    outcome,
    user_agent: typeof userAgent === "string" ? userAgent.slice(0, 255) : null,
    created_at: new Date().toISOString(),
  };
};
