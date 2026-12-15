import { serve } from "https://deno.land/std@0.174.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";
import {
  buildAuditEntry,
  deriveAdminRateLimitIdentifier,
  resolveAdminUser,
} from "../_shared/auth-identity.mjs";
import {
  extractStoragePathFromLegacyReference,
  getBearerToken,
  isOriginAllowed,
  parseAllowedOrigins,
  SIGNED_URL_EXPIRES_SECONDS,
} from "../_shared/security.mjs";

// Administrator-only photo retrieval.
//
// The caller must present a valid Supabase Auth access token for a user
// who is an administrator according to trusted, server-set claims only
// (Auth app_metadata, or the server-only ADMIN_USER_IDS secret). Ordinary
// authenticated users, anonymous callers, and the publishable/anon key on
// its own are rejected. No service credential is ever returned; the
// service client stays server-side and only mints a 5-minute signed URL.
//
// Deploy with Supabase Auth JWT verification enabled (the default) where
// the gateway supports it; this handler enforces the same checks itself
// so it remains safe when deployed with JWT verification disabled.

const jsonResponse = (
  body: Record<string, unknown>,
  status = 200,
  origin: string | null = null,
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Cache-Control": "no-store",
    },
  });

const getServiceRoleKey = (): string | null => {
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");

  if (secretKeys) {
    try {
      const parsed = JSON.parse(secretKeys) as Record<string, unknown>;
      if (typeof parsed.default === "string" && parsed.default) {
        return parsed.default;
      }
    } catch {
      // Fall back to the legacy secret names when the JSON secret map is absent.
    }
  }

  return (
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    Deno.env.get("SERVICE_ROLE_KEY") ||
    null
  );
};

// The publishable/anon key is public and is used only for Supabase Auth
// token verification. The service-role client is used exclusively for the
// privileged application lookup, signed-URL issuance, and audit inserts.
const getAuthKey = (): string | null =>
  Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
  Deno.env.get("SUPABASE_ANON_KEY") ||
  null;

const parsePositiveInt = (raw: string | null, fallback: number): number => {
  const parsed = parseInt(raw ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const parseBooleanFlag = (raw: string | null): boolean =>
  (raw ?? "").trim().toLowerCase() === "true";

const parseAdminUserIds = (raw: string | undefined): string[] =>
  (raw ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

const parseApplicationId = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return String(value);
  }
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value.trim())) {
    return value.trim();
  }
  return null;
};

serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  const allowedOrigins = parseAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? "",
  );
  const originAllowed = isOriginAllowed(requestOrigin, allowedOrigins);
  const responseOrigin = originAllowed ? requestOrigin : null;

  // CORS is not authentication — the JWT/admin checks below are. When a
  // browser Origin is present it must be allowlisted; non-browser admin
  // tooling may omit Origin and is still fully authenticated by JWT.
  if (req.method === "OPTIONS") {
    if (requestOrigin && !originAllowed) {
      return jsonResponse({ error: "Origin not allowed." }, 403, null);
    }
    return new Response("ok", {
      status: 204,
      headers: {
        ...(responseOrigin
          ? { "Access-Control-Allow-Origin": responseOrigin }
          : {}),
        "Access-Control-Allow-Headers":
          "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Cache-Control": "no-store",
      },
    });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse(
      { error: "Method not allowed. Use GET or POST." },
      405,
      responseOrigin,
    );
  }
  if (requestOrigin && !originAllowed) {
    return jsonResponse({ error: "Origin not allowed." }, 403, null);
  }

  // Require a valid Supabase Auth JWT. Verification is delegated to
  // Supabase Auth using a publishable/anon-key Auth client; missing,
  // invalid, expired, non-administrator, and (optionally) non-AAL2 tokens
  // fail closed. The service-role client is not used for token verification.
  const token = getBearerToken(req.headers.get("authorization"));
  if (!token) {
    return jsonResponse({ error: "Unauthorized." }, 401, responseOrigin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAuthKey = getAuthKey();
  const supabaseServiceKey = getServiceRoleKey();
  if (!supabaseUrl || !supabaseAuthKey || !supabaseServiceKey) {
    return jsonResponse(
      { error: "Supabase is not configured on the server." },
      500,
      responseOrigin,
    );
  }

  const authSupabase = createClient(supabaseUrl, supabaseAuthKey);
  const serviceSupabase = createClient(supabaseUrl, supabaseServiceKey);

  const adminUserIds = parseAdminUserIds(
    Deno.env.get("ADMIN_USER_IDS") ?? undefined,
  );
  const requireAal2 = parseBooleanFlag(Deno.env.get("REQUIRE_ADMIN_AAL2"));
  const authResult = await resolveAdminUser({
    token,
    getUser: (jwt: string) => authSupabase.auth.getUser(jwt),
    adminUserIds,
    requireAal2,
  });
  if (!authResult.ok) {
    return jsonResponse(
      { error: authResult.error },
      authResult.status,
      responseOrigin,
    );
  }

  const { user } = authResult;

  // Per-administrator rate limiting using the project's existing sliding-
  // window primitive, with a distinct admin_photo: identifier namespace.
  // Fail closed if the database-backed check cannot be completed.
  const adminRateLimitMax = parsePositiveInt(
    Deno.env.get("ADMIN_PHOTO_RATE_LIMIT_MAX"),
    30,
  );
  const adminRateLimitWindowSeconds = parsePositiveInt(
    Deno.env.get("ADMIN_PHOTO_RATE_LIMIT_WINDOW_SECONDS"),
    3600,
  );
  let adminRateLimit: {
    allowed: boolean;
    remaining: number;
    resetAt: string;
  };
  try {
    const { data, error } = await serviceSupabase.rpc(
      "check_submission_rate_limit",
      {
        p_identifier: deriveAdminRateLimitIdentifier(user.id),
        p_limit: adminRateLimitMax,
        p_window_seconds: adminRateLimitWindowSeconds,
      },
    );
    if (error) {
      throw error;
    }
    if (!data || typeof data.allowed !== "boolean") {
      throw new Error("Admin rate-limit response was malformed.");
    }
    adminRateLimit = {
      allowed: data.allowed,
      remaining: data.remaining ?? 0,
      resetAt: data.reset_at ?? new Date().toISOString(),
    };
  } catch (rateLimitError) {
    console.error("Admin photo rate-limit check failed:", rateLimitError);
    return jsonResponse(
      { error: "Rate limiting unavailable. Request was rejected." },
      503,
      responseOrigin,
    );
  }
  if (!adminRateLimit.allowed) {
    return jsonResponse(
      {
        error: "Too many photo requests. Try again later.",
        retryAfter: adminRateLimit.resetAt,
      },
      429,
      responseOrigin,
    );
  }

  // Audit helper. The audit table is server-only (service_role); it never
  // contains access tokens or signed URLs. Success writes are fail-closed:
  // if the audit insert fails, no signed URL is returned.
  const logAudit = async (entry: {
    adminUserId: string;
    applicationId: string | null;
    storagePath: string | null;
    outcome: string;
  }) => {
    const { error } = await serviceSupabase
      .from("admin_photo_access_audit")
      .insert(
        buildAuditEntry({
          adminUserId: entry.adminUserId,
          applicationId: entry.applicationId,
          storagePath: entry.storagePath,
          outcome: entry.outcome,
          userAgent: req.headers.get("user-agent"),
        }),
      );
    return error;
  };

  let applicationIdRaw: unknown =
    new URL(req.url).searchParams.get("application_id") ??
    new URL(req.url).searchParams.get("applicationId");

  if (req.method === "POST") {
    try {
      const body = await req.json();
      applicationIdRaw = body?.application_id ?? body?.applicationId ?? applicationIdRaw;
    } catch {
      await logAudit({
        adminUserId: user.id,
        applicationId: null,
        storagePath: null,
        outcome: "invalid_request",
      }).catch((auditError: unknown) =>
        console.error("Could not write audit log:", auditError),
      );
      return jsonResponse({ error: "Invalid request body." }, 400, responseOrigin);
    }
  }
  const applicationId = parseApplicationId(applicationIdRaw);
  if (!applicationId) {
    await logAudit({
      adminUserId: user.id,
      applicationId: null,
      storagePath: null,
      outcome: "invalid_request",
    }).catch((auditError: unknown) =>
      console.error("Could not write audit log:", auditError),
    );
    return jsonResponse(
      { error: "A valid application_id is required." },
      400,
      responseOrigin,
    );
  }

  const { data: application, error: lookupError } = await serviceSupabase
    .from("applications")
    .select("id, photo_path, photo_url, photo_file_name, created_at")
    .eq("id", applicationId)
    .maybeSingle();

  if (lookupError) {
    console.error("get-application-photo lookup failed:", lookupError);
    await logAudit({
      adminUserId: user.id,
      applicationId,
      storagePath: null,
      outcome: "lookup_failed",
    }).catch((auditError: unknown) =>
      console.error("Could not write audit log:", auditError),
    );
    return jsonResponse(
      { error: "Photo lookup failed." },
      500,
      responseOrigin,
    );
  }
  if (!application) {
    await logAudit({
      adminUserId: user.id,
      applicationId,
      storagePath: null,
      outcome: "not_found",
    }).catch((auditError: unknown) =>
      console.error("Could not write audit log:", auditError),
    );
    return jsonResponse({ error: "Application not found." }, 404, responseOrigin);
  }

  const storagePath = extractStoragePathFromLegacyReference({
    photoPath: application.photo_path,
    photoUrl: application.photo_url,
  });
  if (!storagePath) {
    await logAudit({
      adminUserId: user.id,
      applicationId,
      storagePath: null,
      outcome: "no_photo_path",
    }).catch((auditError: unknown) =>
      console.error("Could not write audit log:", auditError),
    );
    return jsonResponse(
      {
        error:
          "No photo storage path is stored for this application. See the legacy photo recovery steps in the README; the application record itself is preserved.",
      },
      404,
      responseOrigin,
    );
  }

  const { data: signedUrlData, error: signedUrlError } = await serviceSupabase.storage
    .from("application-photos")
    .createSignedUrl(storagePath, SIGNED_URL_EXPIRES_SECONDS);

  if (signedUrlError || !signedUrlData?.signedUrl) {
    console.error("get-application-photo signing failed:", signedUrlError);
    await logAudit({
      adminUserId: user.id,
      applicationId,
      storagePath: null,
      outcome: "signing_failed",
    }).catch((auditError: unknown) =>
      console.error("Could not write audit log:", auditError),
    );
    return jsonResponse(
      { error: "Could not create a signed URL for this photo." },
      500,
      responseOrigin,
    );
  }

  // Fail closed on audit write failure: do not return a signed URL unless
  // the administrator access has been recorded.
  const auditError = await logAudit({
    adminUserId: user.id,
    applicationId,
    storagePath,
    outcome: "success",
  });
  if (auditError) {
    console.error("Could not write successful photo-access audit log:", auditError);
    return jsonResponse(
      { error: "Access could not be recorded. Request was rejected." },
      503,
      responseOrigin,
    );
  }

  return jsonResponse(
    {
      signedUrl: signedUrlData.signedUrl,
      expiresInSeconds: SIGNED_URL_EXPIRES_SECONDS,
      expiresAt: new Date(
        Date.now() + SIGNED_URL_EXPIRES_SECONDS * 1000,
      ).toISOString(),
    },
    200,
    responseOrigin,
  );
});
