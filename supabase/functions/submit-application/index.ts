import { serve } from "https://deno.land/std@0.174.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";
import {
  buildApplicationRow,
  deriveSubmissionRateLimitIdentifier,
  resolveVerifiedUser,
} from "../_shared/auth-identity.mjs";
import {
  isOriginAllowed,
  isPublicSubmissionsEnabled,
  parseAllowedOrigins,
  getBearerToken,
} from "../_shared/security.mjs";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// Rate limits: max submissions per sliding window per client identifier.
const parsedRateLimitMax = parseInt(Deno.env.get("RATE_LIMIT_MAX") || "5", 10);
const rateLimitMax =
  Number.isInteger(parsedRateLimitMax) && parsedRateLimitMax > 0
    ? parsedRateLimitMax
    : 5;
const parsedRateLimitWindowSeconds = parseInt(
  Deno.env.get("RATE_LIMIT_WINDOW_SECONDS") || "3600",
  10,
);
const rateLimitWindowSeconds =
  Number.isInteger(parsedRateLimitWindowSeconds) &&
  parsedRateLimitWindowSeconds > 0
    ? parsedRateLimitWindowSeconds
    : 3600;

const maxPhotoSize = 5 * 1024 * 1024;
const allowedPhotoTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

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
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
    },
  });

const corsPreflight = (origin: string | null) =>
  new Response("ok", {
    status: 204,
    headers: {
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Max-Age": "86400",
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

// The publishable/anon key is public and is only used to call Supabase Auth
// for token verification. The service role is used exclusively for the
// privileged database/storage operations below.
const getAuthKey = (): string | null =>
  Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
  Deno.env.get("SUPABASE_ANON_KEY") ||
  null;

const isValidBirthday = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const birthday = new Date(`${value}T00:00:00.000Z`);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  return (
    !Number.isNaN(birthday.getTime()) &&
    birthday.toISOString().slice(0, 10) === value &&
    birthday <= today
  );
};

const isValidSubmission = (value: unknown): value is Record<string, string> => {
  if (!value || typeof value !== "object") {
    return false;
  }

  const submission = value as Record<string, unknown>;
  const requiredFields = [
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

  if (
    requiredFields.some((field) => {
      const fieldValue = submission[field];
      return (
        typeof fieldValue !== "string" ||
        fieldValue.trim().length === 0 ||
        fieldValue.trim().length > 120
      );
    })
  ) {
    return false;
  }

  return (
    (submission.gender === "ወንድ" || submission.gender === "ሴት") &&
    isValidBirthday(submission.birthday as string) &&
    /^\+251 [79]\d \d{3} \d{4}$/.test(submission.phone as string) &&
    /^\d{1,30}$/.test(submission.house as string) &&
    /^\d{3,30}$/.test(submission.identity as string)
  );
};

// Verify an hCaptcha token with hCaptcha's verification API.
// A bounded timeout prevents the Edge Function from hanging when hCaptcha
// is slow or unreachable, which would otherwise exceed the function timeout.
const verifyCaptcha = async (
  secretKey: string,
  token: string,
): Promise<boolean> => {
  if (!secretKey || !token) {
    return false;
  }

  const formData = new FormData();
  formData.append("secret", secretKey);
  formData.append("response", token);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2000);

  try {
    const response = await fetch("https://hcaptcha.com/siteverify", {
      method: "POST",
      body: formData,
      signal: controller.signal,
    });
    const result = await response.json();
    return result.success === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
};

// Atomic sliding-window rate-limit check via PostgreSQL RPC.
// Returns { allowed, remaining, resetAt } or throws on failure. The caller
// must fail closed when this throws.
const checkRateLimit = async (
  supabase: ReturnType<typeof createClient>,
  identifier: string,
): Promise<{ allowed: boolean; remaining: number; resetAt: string }> => {
  const { data, error } = await supabase.rpc("check_submission_rate_limit", {
    p_identifier: identifier,
    p_limit: rateLimitMax,
    p_window_seconds: rateLimitWindowSeconds,
  });

  if (error) {
    throw error;
  }
  if (!data || typeof data.allowed !== "boolean") {
    throw new Error("Rate-limit response was malformed.");
  }

  return {
    allowed: data.allowed,
    remaining: data.remaining ?? 0,
    resetAt: data.reset_at ?? new Date().toISOString(),
  };
};

serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  // ALLOWED_ORIGINS must be explicitly configured as a server secret.
  // There is no permissive default: an unset or empty allowlist fails
  // closed. CORS is not authentication; it only restricts which browser
  // origins may call this endpoint.
  const allowedOrigins = parseAllowedOrigins(
    Deno.env.get("ALLOWED_ORIGINS") ?? "",
  );
  const originAllowed = isOriginAllowed(requestOrigin, allowedOrigins);
  const responseOrigin = originAllowed ? requestOrigin : null;

  // Handle CORS preflight requests for approved origins only.
  if (req.method === "OPTIONS") {
    if (allowedOrigins.length === 0) {
      return jsonResponse(
        { error: "Server origin allowlist is not configured." },
        500,
        null,
      );
    }
    if (!originAllowed) {
      return jsonResponse({ error: "Origin not allowed." }, 403, null);
    }
    return corsPreflight(responseOrigin);
  }

  // Only POST submissions are accepted.
  if (req.method !== "POST") {
    return jsonResponse(
      { error: "Method not allowed. Use POST." },
      405,
      responseOrigin,
    );
  }

  // Independent submission enable switch. This is checked before rate
  // limiting, CAPTCHA verification, photo upload, database insertion, and
  // any email notification, and it defaults to disabled when the variable
  // is missing. Supabase credentials alone never enable submissions; only
  // the exact value "true" does. Keep the production value false until
  // every other safeguard is deployed and verified.
  const submissionsEnabled = isPublicSubmissionsEnabled(
    Deno.env.get("PUBLIC_SUBMISSIONS_ENABLED"),
  );
  if (!submissionsEnabled) {
    return jsonResponse(
      { error: "Public submissions are disabled." },
      403,
      responseOrigin,
    );
  }

  if (allowedOrigins.length === 0) {
    return jsonResponse(
      { error: "Server origin allowlist is not configured." },
      500,
      null,
    );
  }
  if (!originAllowed) {
    return jsonResponse({ error: "Origin not allowed." }, 403, null);
  }

  // Supabase service client (server-side only; never exposed to the browser).
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = getServiceRoleKey();

  if (!supabaseUrl || !supabaseServiceKey || !getAuthKey()) {
    return jsonResponse(
      { error: "Supabase is not configured on the server." },
      500,
      responseOrigin,
    );
  }

  // Authentication is required before any work: parse/verify the caller's
  // Supabase Auth token with the Auth server, then use only the verified
  // user ID (sub) as the rate-limit identity. A user ID in the request body
  // is never read. The service-role client is used only for privileged
  // database/storage operations.
  const authSupabase = createClient(supabaseUrl, getAuthKey() as string);
  const serviceSupabase = createClient(supabaseUrl, supabaseServiceKey);
  const authToken = getBearerToken(req.headers.get("authorization"));
  if (!authToken) {
    return jsonResponse(
      { error: "Authentication required." },
      401,
      responseOrigin,
    );
  }

  const authResult = await resolveVerifiedUser({
    token: authToken,
    getUser: (jwt: string) => authSupabase.auth.getUser(jwt),
  });
  if (!authResult.ok) {
    return jsonResponse(
      { error: authResult.error },
      authResult.status,
      responseOrigin,
    );
  }

  const verifiedUserId = authResult.user.id;
  let uploadedFileName: string | null = null;

  try {
    const formData = await req.formData();
    const captchaToken = formData.get("hcaptcha_token") as string | null;

    const hcaptchaSecretKey = Deno.env.get("HCAPTCHA_SECRET_KEY") || "";
    const hcaptchaSiteKey = Deno.env.get("HCAPTCHA_SITE_KEY") || "";
    if (!hcaptchaSiteKey || !hcaptchaSecretKey) {
      return jsonResponse(
        { error: "CAPTCHA is not configured on the server." },
        500,
        responseOrigin,
      );
    }

    // CAPTCHA remains an additional bot check. It is not the rate-limit
    // identity: the verified Supabase user ID is.
    const captchaValid = await verifyCaptcha(
      hcaptchaSecretKey,
      captchaToken ?? "",
    );
    if (!captchaValid) {
      return jsonResponse(
        { error: "CAPTCHA verification failed." },
        400,
        responseOrigin,
      );
    }

    // ---- Rate limiting (server-side, PostgreSQL-backed, sliding window) ----
    // The primary identity is the verified Supabase user ID. Client-supplied
    // forwarding headers and request-body user IDs are never used. Fail
    // closed if the database-backed check cannot be completed.
    let rateLimitIdentifier: string;
    try {
      rateLimitIdentifier = deriveSubmissionRateLimitIdentifier(verifiedUserId);
    } catch (identifierError) {
      console.error("Could not derive rate-limit identifier:", identifierError);
      return jsonResponse(
        { error: "Rate limiting unavailable. Submission was rejected." },
        503,
        responseOrigin,
      );
    }

    let rateLimit: Awaited<ReturnType<typeof checkRateLimit>>;
    try {
      rateLimit = await checkRateLimit(serviceSupabase, rateLimitIdentifier);
    } catch (rateLimitError) {
      console.error("Rate-limit check failed:", rateLimitError);
      return jsonResponse(
        { error: "Rate limiting unavailable. Submission was rejected." },
        503,
        responseOrigin,
      );
    }
    if (!rateLimit.allowed) {
      return jsonResponse(
        {
          error: "Too many submissions. Try again later.",
          retryAfter: rateLimit.resetAt,
        },
        429,
        responseOrigin,
      );
    }

    const submissionRaw = formData.get("submission") as string | null;
    const photo = formData.get("photo") as File | null;

    if (!submissionRaw) {
      return jsonResponse(
        { error: "Missing submission payload." },
        400,
        responseOrigin,
      );
    }

    let submission: unknown;
    try {
      submission = JSON.parse(submissionRaw);
    } catch {
      return jsonResponse(
        { error: "Invalid submission payload." },
        400,
        responseOrigin,
      );
    }

    if (!isValidSubmission(submission)) {
      return jsonResponse(
        { error: "Invalid application fields." },
        400,
        responseOrigin,
      );
    }

    if (
      !(photo instanceof File) ||
      photo.size === 0 ||
      photo.size > maxPhotoSize ||
      !allowedPhotoTypes.has(photo.type)
    ) {
      return jsonResponse(
        { error: "A JPG, PNG, GIF, or WEBP photo up to 5 MB is required." },
        400,
        responseOrigin,
      );
    }

    // ---- Upload photo to the private application-photos bucket ----
    const extensionByType: Record<string, string> = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/gif": ".gif",
      "image/webp": ".webp",
    };
    uploadedFileName = `${crypto.randomUUID()}${extensionByType[photo.type]}`;

    const { error: uploadError } = await serviceSupabase.storage
      .from("application-photos")
      .upload(uploadedFileName, photo, {
        cacheControl: "3600",
        upsert: false,
        contentType: photo.type,
      });

    if (uploadError) {
      throw uploadError;
    }

    // No URL of any kind is issued to the submitter. The storage path is
    // persisted on the application row so that only the administrator-only
    // get-application-photo function can later mint a short-lived signed
    // URL. The row's user_id is the verified Auth sub; any user ID in the
    // submission payload is ignored by buildApplicationRow.
    const { error: insertError } = await serviceSupabase
      .from("applications")
      .insert([
        buildApplicationRow({
          submission,
          userId: verifiedUserId,
          photoPath: uploadedFileName,
          photoFileName: photo.name,
        }),
      ]);

    if (insertError) {
      throw insertError;
    }

    return jsonResponse(
      { message: "Application saved successfully." },
      200,
      responseOrigin,
    );
  } catch (error) {
    console.error("submit-application error:", error);

    if (uploadedFileName) {
      await serviceSupabase.storage
        .from("application-photos")
        .remove([uploadedFileName])
        .catch((cleanupError: unknown) =>
          console.error(
            "Could not remove orphaned application photo:",
            cleanupError,
          ),
        );
    }

    return jsonResponse({ error: "Submission failed." }, 500, responseOrigin);
  }
});
