import { serve } from "https://deno.land/std@0.174.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ApplicationPayload {
  name: string;
  gender: string;
  birthday: string;
  birthplace: string;
  region: string;
  zone: string;
  district: string;
  house: string;
  phone: string;
  identity: string;
}

const maxPhotoSize = 5 * 1024 * 1024;
const allowedPhotoTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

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

const isValidSubmission = (value: unknown): value is ApplicationPayload => {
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

serve(async (req: Request) => {
  // Handle CORS preflight requests.
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 204, headers: corsHeaders });
  }

  // Only POST submissions are accepted.
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Use POST." }, 405);
  }

  // Supabase service client (server-side only; never exposed to the browser).
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = getServiceRoleKey();

  if (!supabaseUrl || !supabaseServiceKey) {
    return jsonResponse(
      { error: "Supabase is not configured on the server." },
      500,
    );
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  let uploadedFileName: string | null = null;

  try {
    const formData = await req.formData();
    const submissionRaw = formData.get("submission") as string | null;
    const photo = formData.get("photo") as File | null;

    if (!submissionRaw) {
      return jsonResponse({ error: "Missing submission payload." }, 400);
    }

    let submission: unknown;
    try {
      submission = JSON.parse(submissionRaw);
    } catch {
      return jsonResponse({ error: "Invalid submission payload." }, 400);
    }

    if (!isValidSubmission(submission)) {
      return jsonResponse({ error: "Invalid application fields." }, 400);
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
      );
    }

    let photoUrl: string | null = null;
    let photoFileName: string | null = null;

    // Upload the photo to the public application-photos bucket using a generated
    // path so a client-provided filename cannot escape the bucket directory.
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

    const { data: publicUrlData } = supabase.storage
      .from("application-photos")
      .getPublicUrl(uploadedFileName);

    photoUrl = publicUrlData.publicUrl;
    photoFileName = photo.name;

    // Insert through the server-only client so the browser never receives a
    // service key and the table does not need an anonymous insert policy.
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
          photo_url: photoUrl,
          photo_file_name: photoFileName,
          created_at: new Date().toISOString(),
        },
      ]);

    if (insertError) {
      throw insertError;
    }

    return jsonResponse({ message: "Application saved successfully." });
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

    return jsonResponse({ error: "Submission failed." }, 500);
  }
});
