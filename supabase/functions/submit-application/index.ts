import { serve } from "https://deno.land/std@0.174.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// Comma-separated list of allowed origins. CORS is not authentication; it only
// restricts which browser origins may call this endpoint. The production
// Vercel domain and approved local development origins must be listed here.
const allowedOriginsRaw = Deno.env.get("ALLOWED_ORIGINS") ||
  "http://localhost:4173,http://localhost:5173,http://127.0.0.1:4173,http://127.0.0.1:5173";
const allowedOrigins = new Set(
  allowedOriginsRaw.split(",").map((o) => o.trim()).filter(Boolean),
);

const hcaptchaSiteKey = Deno.env.get("HCAPTCHA_SITE_KEY") || "";
const hcaptchaSecretKey = Deno.env.get("HCAPTCHA_SECRET_KEY") || "";

// Rate limits: max submissions per window per client IP.
const rateLimitMax = parseInt(Deno.env.get("RATE_LIMIT_MAX") || "5", 10);
const rateLimitWindowSeconds = parseInt(
  Deno.env.get("RATE_LIMIT_WINDOW_SECONDS") || "3600",
  10,
);

const maxPhotoSize = 5 * 1024 * 1024;
const allowedPhotoTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

// Short-lived signed URL lifetime (seconds). Photos are never returned as
// permanent public URLs; the bucket is private.
const signedUrlExpiresIn = 300;

const jsonResponse = (body: Record<string, unknown>, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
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
    },
  });

const isOriginAllowed = (origin: string | null): boolean => {
  if (!origin) return false;
  return allowedOrigins.has(origin);
};

const clientIp = (req: Request): string => {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp;
  return "unknown";
};

const getServiceRoleKey = () => {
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
    Deno.env.get("SERVICE_ROLE_KEY")
  );
};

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
    requiredFields.some(
      (field) => {
        const fieldValue = submission[field];
        return (
          typeof fieldValue !== "string" ||
          fieldValue.trim().length === 0 ||
          fieldValue.trim().length > 120
        );
      },
    )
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
    // hCaptcha is used instead of a third-party CAPTCHA provider to avoid
    // external hosting dependencies.
const verifyCaptcha = async (token: string): Promise<boolean> => {
  if (!hcaptchaSecretKey || !token) {
    return false;
  }

  const formData = new FormData();
  formData.append("secret", hcaptchaSecretKey);
  formData.append("response", token);

  try {
    const response = await fetch("https://hcaptcha.com/siteverify", {
      method: "POST",
      body: formData,
    });
    const result = await response.json();
    return result.success === true;
  } catch {
    return false;
  }
};

// Atomic rate-limit check via PostgreSQL RPC.
// Returns { allowed, remaining, resetAt } or throws on failure.
const checkRateLimit = async (
  supabase: ReturnType<typeof createClient>,
  identifier: string,
): Promise<{ allowed: boolean; remaining: number; resetAt: string }> => {
  const { data, error } = await supabase.rpc(
    "check_submission_rate_limit",
    {
      p_identifier: identifier,
      p_limit: rateLimitMax,
      p_window_seconds: rateLimitWindowSeconds,
    },
  );

  if (error) {
    throw error;
  }

  return {
    allowed: data?.allowed ?? false,
    remaining: data?.remaining ?? 0,
    resetAt: data?.reset_at ?? new Date().toISOString(),
  };
};

serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin");
  const origin = isOriginAllowed(requestOrigin) ? requestOrigin : null;

  // Reject requests from disallowed origins. CORS is not authentication,
  // but it reduces the attack surface for browser-based abuse.
  if (!origin) {
    return jsonResponse(
      { error: "Origin not allowed." },
      403,
      null,
    );
  }

  // Handle CORS preflight requests.
  if (req.method === "OPTIONS") {
    return corsPreflight(origin);
  }

  // Only POST submissions are accepted.
  if (req.method !== "POST") {
    return jsonResponse(
      { error: "Method not allowed. Use POST." },
      405,
      origin,
    );
  }

  // Supabase service client (server-side only; never exposed to the browser).
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = getServiceRoleKey();

  if (!supabaseUrl || !supabaseServiceKey) {
    return jsonResponse(
      { error: "Supabase is not configured on the server." },
      500,
      origin,
    );
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  let uploadedFileName: string | null = null;

  try {
    // ---- Rate limiting (server-side, PostgreSQL-backed) ----
    const rateLimit = await checkRateLimit(supabase, clientIp(req));
    if (!rateLimit.allowed) {
      return jsonResponse(
        {
          error: "Too many submissions. Try again later.",
          retryAfter: rateLimit.resetAt,
        },
        429,
        origin,
      );
    }

    // ---- hCaptcha verification ----
    const formData = await req.formData();
    const captchaToken = formData.get("hcaptcha_token") as string | null;

    if (!hcaptchaSiteKey || !hcaptchaSecretKey) {
      return jsonResponse(
        { error: "CAPTCHA is not configured on the server." },
        500,
        origin,
      );
    }

    const captchaValid = await verifyCaptcha(captchaToken ?? "");
    if (!captchaValid) {
      return jsonResponse(
        { error: "CAPTCHA verification failed." },
        400,
        origin,
      );
    }

    const submissionRaw = formData.get("submission") as string | null;
    const photo = formData.get("photo") as File | null;

    if (!submissionRaw) {
      return jsonResponse(
        { error: "Missing submission payload." },
        400,
        origin,
      );
    }

    let submission: unknown;
    try {
      submission = JSON.parse(submissionRaw);
    } catch {
      return jsonResponse(
        { error: "Invalid submission payload." },
        400,
        origin,
      );
    }

    if (!isValidSubmission(submission)) {
      return jsonResponse(
        { error: "Invalid application fields." },
        400,
        origin,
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
        origin,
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

    const { error: uploadError } = await supabase.storage
      .from("application-photos")
      .upload(uploadedFileName, photo, {
        cacheControl: "3600",
        upsert: false,
        contentType: photo.type,
      });

    if (uploadError) {
      throw uploadError;
    }

    // Create a short-lived signed URL for authorized internal access only.
    // The bucket is private: no permanent public URL is ever issued or returned.
    const { data: signedUrlData, error: signedUrlError } =
      await supabase.storage
        .from("application-photos")
        .createSignedUrl(uploadedFileName, signedUrlExpiresIn);

    if (signedUrlError) {
      throw signedUrlError;
    }

    // The signed URL is available for authorized internal review (signedUrlData.signedUrl)
    // but is deliberately NOT returned to the unauthenticated submitter.

    // ---- Insert application record through the service-role client ----
    const { error: insertError } = await supabase
      .from("applications")
      .insert([
        {
          name: submission.name,
          gender: submission.gender,
          birthday: submission.birthday || null,
          birthplace: submission.birthplace,
          region: submission.region,
          zone: submission.zone,
          district: submission.district,
          house: submission.house,
          phone: submission.phone,
          identity: submission.identity,
          photo_url: null, // Photo stored privately; no permanent URL exposed.
          photo_file_name: photo.name,
          created_at: new Date().toISOString(),
        },
      ]);

    if (insertError) {
      throw insertError;
    }

    return jsonResponse(
      { message: "Application saved successfully." },
      200,
      origin,
    );
  } catch (error) {
    console.error("submit-application error:", error);

    if (uploadedFileName) {
      await supabase.storage
        .from("application-photos")
        .remove([uploadedFileName])
        .catch((cleanupError: unknown) =>
          console.error("Could not remove orphaned application photo:", cleanupError),
        );
    }

    return jsonResponse({ error: "Submission failed." }, 500, origin);
  }
});
