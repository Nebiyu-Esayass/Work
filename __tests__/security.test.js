const fs = require("fs");
const path = require("path");

const repoRoot = path.join(__dirname, "..");

const read = (file) => fs.readFileSync(path.join(repoRoot, file), "utf8");

describe("Security: Edge Function CORS origin allowlist", () => {
  const edgeFunction = read("supabase/functions/submit-application/index.ts");

  test("Edge Function defines an explicit origin allowlist", () => {
    expect(edgeFunction).toContain("allowedOrigins");
    expect(edgeFunction).toContain("new Set(");
    expect(edgeFunction).toContain("ALLOWED_ORIGINS");
  });

  test("Edge Function does not use wildcard CORS origin", () => {
    expect(edgeFunction).not.toContain('"Access-Control-Allow-Origin": "*"');
    expect(edgeFunction).not.toContain("Access-Control-Allow-Origin: *");
  });

  test("Edge Function rejects requests from disallowed origins", () => {
    expect(edgeFunction).toContain("Origin not allowed.");
    expect(edgeFunction).toContain("isOriginAllowed");
    expect(edgeFunction).toContain("403");
  });

  test("Edge Function reflects the allowed origin in the response header", () => {
    expect(edgeFunction).toContain("Access-Control-Allow-Origin");
    expect(edgeFunction).toContain("origin");
  });

  test("CORS is not treated as authentication (comment present)", () => {
    expect(edgeFunction).toMatch(/CORS is not authentication/i);
  });
});

describe("Security: server-side rate limiting via PostgreSQL", () => {
  const edgeFunction = read("supabase/functions/submit-application/index.ts");
  const migration = fs.existsSync(
    path.join(repoRoot, "supabase/migrations/002_rate_limiting_and_private_photos.sql"),
  )
    ? read("supabase/migrations/002_rate_limiting_and_private_photos.sql")
    : "";

  test("Sliding-window rate limiting event log exists in migration", () => {
    expect(migration).toContain("rate_limit_events");
    expect(migration).toContain("identifier");
    expect(migration).toContain("created_at");
    // The legacy fixed-window table is retained (hardened, unused), not dropped.
    expect(migration).toContain("rate_limit_submissions");
  });

  test("Rate limiting RPC function exists in migration", () => {
    expect(migration).toContain("check_submission_rate_limit");
    expect(migration).toContain("plpgsql");
  });

  test("Edge Function calls the rate-limit RPC", () => {
    expect(edgeFunction).toContain("check_submission_rate_limit");
    expect(edgeFunction).toContain("supabase.rpc");
  });

  test("Submission rate limiting uses the verified user ID, not headers or body", () => {
    const shared = read("supabase/functions/_shared/auth-identity.mjs");
    const both = `${edgeFunction}\n${shared}`;
    expect(edgeFunction).toContain("resolveVerifiedUser");
    expect(edgeFunction).toContain("deriveSubmissionRateLimitIdentifier");
    expect(edgeFunction).toContain("authSupabase.auth.getUser");
    expect(edgeFunction).toContain("serviceSupabase");
    expect(both).toContain("user:${userId}");
    // Identity headers and client-supplied forwarding data are not used.
    expect(both).not.toMatch(/cf-connecting-ip/i);
    expect(both).not.toMatch(/x-forwarded-for/i);
    expect(both).not.toMatch(/x-real-ip/i);
    expect(both).not.toMatch(/sha256Hex/i);
    expect(edgeFunction).not.toContain("deriveRateLimitIdentifier");
    expect(edgeFunction).not.toContain("extractTrustedClientIp");
    expect(edgeFunction).not.toMatch(/submission\.user_id/);
  });

  test("script.js obtains an anonymous Auth session before submission", () => {
    const script = read("script.js");
    expect(script).toContain("/auth/v1/signup");
    expect(script).toContain("grant_type=refresh_token");
    expect(script).toContain("ensureAnonymousSession");
    expect(script).toContain("Authorization: `Bearer ${session.access_token}`");
    const ensureCall = script.indexOf("session = await ensureAnonymousSession()");
    const captchaRead = script.indexOf("hcaptcha.getResponse");
    expect(ensureCall).toBeGreaterThan(-1);
    expect(ensureCall).toBeLessThan(captchaRead);
    expect(script).not.toContain("Authorization: `Bearer ${supabasePublishableKey}`");
  });

  test("Edge Function rejects requests when rate limit is exceeded", () => {
    expect(edgeFunction).toContain("429");
    expect(edgeFunction).toContain("Too many submissions");
  });

  test("No in-memory rate limiter is used", () => {
    expect(edgeFunction).not.toMatch(/Map\s*\(/s);
    expect(edgeFunction).not.toMatch(/new Map\s*\(/);
    expect(edgeFunction).not.toMatch(/rateLimit.*Map/);
  });
});

describe("Security: hCaptcha verification (non-Cloudflare)", () => {
  const edgeFunction = read("supabase/functions/submit-application/index.ts");
  const script = read("script.js");
  const html = read("index.html");

  test("Edge Function verifies hCaptcha token before processing", () => {
    expect(edgeFunction).toContain("verifyCaptcha");
    expect(edgeFunction).toContain("hcaptcha.com/siteverify");
    expect(edgeFunction).toContain("hcaptcha_token");
    expect(edgeFunction).toContain("HCAPTCHA_SECRET_KEY");
  });

  test("No Cloudflare Turnstile references in Edge Function", () => {
    expect(edgeFunction).not.toMatch(/turnstile/i);
    expect(edgeFunction).not.toMatch(/cloudflare/i);
  });

  test("script.js sends hCaptcha token with submission", () => {
    expect(script).toContain("hcaptcha_token");
    expect(script).toContain("hcaptcha.getResponse");
    expect(script).toContain("HCAPTCHA_SITE_KEY");
  });

  test("index.html includes hCaptcha script", () => {
    expect(html).toContain("js.hcaptcha.com/1/api.js");
  });

  test("index.html includes hCaptcha widget container", () => {
    expect(html).toContain("id=\"hcaptcha-container\"");
  });

  test("script.js requires hCaptcha token when site key is configured", () => {
    expect(script).toContain("hcaptchaRequired");
    expect(script).toContain("CAPTCHA is not available");
  });
});

describe("Security: private photo storage and signed URLs", () => {
  const schema = read("supabase/schema.sql");
  const migration = fs.existsSync(
    path.join(repoRoot, "supabase/migrations/002_rate_limiting_and_private_photos.sql"),
  )
    ? read("supabase/migrations/002_rate_limiting_and_private_photos.sql")
    : "";
  const edgeFunction = read("supabase/functions/submit-application/index.ts");

  test("application-photos bucket is private (public = false)", () => {
    expect(schema).toContain("public = false");
    expect(migration).toContain("public = false");
  });

  test("Administrator endpoint uses createSignedUrl instead of getPublicUrl", () => {
    const adminFunction = read(
      "supabase/functions/get-application-photo/index.ts",
    );
    expect(adminFunction).toContain("createSignedUrl");
    expect(adminFunction).not.toContain("getPublicUrl");
    // The public submission endpoint issues no photo URL at all.
    expect(edgeFunction).not.toContain("createSignedUrl");
    expect(edgeFunction).not.toContain("getPublicUrl");
  });

  test("Signed URL has short expiry (5 minutes, administrator endpoint only)", () => {
    const shared = read("supabase/functions/_shared/security.mjs");
    const adminFunction = read(
      "supabase/functions/get-application-photo/index.ts",
    );
    expect(shared).toContain("SIGNED_URL_EXPIRES_SECONDS = 300");
    expect(adminFunction).toContain("SIGNED_URL_EXPIRES_SECONDS");
  });

  test("No anonymous storage read policies are created", () => {
    expect(schema).not.toContain("Allow public reads on storage");
    expect(schema).not.toContain("storage.objects SELECT");
  });

  test("Edge Function does not return photo URLs to the submitter", () => {
    // The response body should not contain photo_url or signedUrl
    const responseMatch = edgeFunction.match(/return jsonResponse\((\{[^}]*\}),\s*200/s);
    if (responseMatch) {
      const responseBody = responseMatch[1];
      expect(responseBody).not.toContain("photo_url");
      expect(responseBody).not.toContain("signedUrl");
      expect(responseBody).not.toContain("publicUrl");
    }
  });

  test("Application row stores a null photo URL and uses the verified user ID", () => {
    const shared = read("supabase/functions/_shared/auth-identity.mjs");
    expect(shared).toContain("photo_url: null");
    expect(shared).toContain("user_id: userId");
    expect(edgeFunction).toContain("buildApplicationRow");
    expect(edgeFunction).toContain("userId: verifiedUserId");
  });
});

describe("Security: public submissions remain disabled", () => {
  const script = read("script.js");

  test("script.js still gates submissions on publicSubmissionsEnabled", () => {
    expect(script).toContain("publicSubmissionsEnabled");
    expect(script).toContain("Submission is disabled");
  });

  test("Submit button requires publicSubmissionsEnabled", () => {
    expect(script).toContain("publicSubmissionsEnabled &&");
  });
});

describe("Build: dist production output", () => {
  const buildScript = fs.existsSync(path.join(repoRoot, "scripts/build-dist.mjs"))
    ? read("scripts/build-dist.mjs")
    : "";
  const vercelConfig = JSON.parse(read("vercel.json"));

  test("Build script exists", () => {
    expect(buildScript.length).toBeGreaterThan(0);
  });

  test("Build script copies only production assets", () => {
    expect(buildScript).toContain("index.html");
    expect(buildScript).toContain("styles.css");
    expect(buildScript).toContain("script.js");
    expect(buildScript).toContain("runtime-config.js");
  });

  test("Build script copies only the expected production assets", () => {
    expect(buildScript).toContain('"index.html"');
    expect(buildScript).toContain('"styles.css"');
    expect(buildScript).toContain('"script.js"');
    expect(buildScript).toContain("runtime-config.js");
    // No .env or sensitive files in the copy list.
    expect(buildScript).not.toMatch(/copyFile\([^)]*\.env/);
    expect(buildScript).not.toMatch(/copyFile\([^)]*__tests__/);
    expect(buildScript).not.toMatch(/copyFile\([^)]*supabase\//);
    expect(buildScript).not.toMatch(/copyFile\([^)]*node_modules/);
    expect(buildScript).not.toMatch(/copyFile\([^)]*\.git/);
  });

  test("vercel.json outputDirectory is dist", () => {
    expect(vercelConfig.outputDirectory).toBe("dist");
  });

  test("vercel.json framework preset remains Other (null)", () => {
    expect(vercelConfig.framework).toBeNull();
  });

  test("vercel.json buildCommand uses build-dist script", () => {
    expect(vercelConfig.buildCommand).toContain("build-dist");
  });

  test("Build script cleans dist before building", () => {
    expect(buildScript).toContain("rm");
    expect(buildScript).toContain("dist");
  });
});

describe("Build: runtime-config generation", () => {
  const configScript = read("scripts/generate-runtime-config.mjs");
  const buildScript = read("scripts/build-dist.mjs");

  test("Runtime config includes hcaptchaSiteKey", () => {
    expect(configScript).toContain("hcaptchaSiteKey");
    expect(configScript).toContain("HCAPTCHA_SITE_KEY");
  });

  test("Build script generates runtime-config.js", () => {
    expect(buildScript).toContain("__WORK_OPPORTUNITY_CONFIG__");
    expect(buildScript).toContain("runtime-config.js");
  });
});
