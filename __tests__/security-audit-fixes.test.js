const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const repoRoot = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(repoRoot, file), "utf8");

const submitFunction = read("supabase/functions/submit-application/index.ts");
const adminFunction = read("supabase/functions/get-application-photo/index.ts");
const script = read("script.js");
const sharedSecurity = read("supabase/functions/_shared/security.mjs");
const sharedAuth = read("supabase/functions/_shared/auth-identity.mjs");
const migration002 = read(
  "supabase/migrations/002_rate_limiting_and_private_photos.sql",
);
const migration003 = read(
  "supabase/migrations/003_admin_photo_audit_and_user_id.sql",
);
const schema = read("supabase/schema.sql");

const handlerOf = (source) => source.slice(source.indexOf("serve(async"));

// Runs the shared ESM helpers in a child Node process (Jest here loads
// tests as CommonJS, so it cannot import the .mjs modules directly) and
// returns a JSON matrix of results for the assertions below.
const loadSharedResults = () => {
  const program = `
    import { pathToFileURL } from "node:url";
    const security = await import(pathToFileURL(process.env.SECURITY_PATH).href);
    const auth = await import(pathToFileURL(process.env.AUTH_PATH).href);
    const capture = [];
    const mockGetUser = (result) => async (token) => {
      capture.push(token);
      return result;
    };

    const out = {
      flags: [
        undefined, null, "", "false", "FALSE", "true", " TRUE ", "True",
        "1", "yes", "0", true, false, 1,
      ].map((value) => security.parsePublicSubmissionsEnabled(value)),
      origins: security.parseAllowedOrigins(
        "https://app.example.com, http://localhost:4173, *, garbage, https://app.example.com/, ftp://x.example, https://user:pass@h.example"
      ),
      emptyOrigins: security.parseAllowedOrigins(""),
      missingOrigins: security.parseAllowedOrigins(undefined),
      originOk: security.isOriginAllowed("https://app.example.com", ["https://app.example.com"]),
      originBad: security.isOriginAllowed("https://evil.example.com", ["https://app.example.com"]),
      originNone: security.isOriginAllowed(null, ["https://app.example.com"]),
      originWildcard: security.isOriginAllowed("*", ["https://app.example.com"]),
      signedExpiry: security.SIGNED_URL_EXPIRES_SECONDS,
      submissionId1: auth.deriveSubmissionRateLimitIdentifier("user-1"),
      submissionId2: auth.deriveSubmissionRateLimitIdentifier("user-2"),
      adminId: auth.deriveAdminRateLimitIdentifier("admin-1"),
      invalidSubmissionId: (() => {
        try {
          auth.deriveSubmissionRateLimitIdentifier("");
          return "no-error";
        } catch {
          return "error";
        }
      })(),
      longSubmissionId: (() => {
        try {
          auth.deriveSubmissionRateLimitIdentifier("x".repeat(201));
          return "no-error";
        } catch {
          return "error";
        }
      })(),
      buildRow: auth.buildApplicationRow({
        submission: {
          name: "A",
          gender: "ወንድ",
          birthday: "1990-01-01",
          birthplace: "X",
          region: "R",
          zone: "Z",
          district: "D",
          house: "1",
          phone: "+251 91 123 4567",
          identity: "123",
          user_id: "forged-user",
          sub: "forged-sub",
          extra: "ignored",
        },
        userId: "verified-user",
        photoPath: "p.jpg",
        photoFileName: "f.jpg",
      }),
      audit: auth.buildAuditEntry({
        adminUserId: "admin-1",
        applicationId: "42",
        storagePath: "p.jpg",
        outcome: "success",
        userAgent: "a".repeat(300),
      }),
      missingToken: await auth.resolveVerifiedUser({
        token: null,
        getUser: async () => {
          capture.push("MISSING_CALL");
          return { data: { user: { id: "u" } } };
        },
      }),
      invalidToken: await auth.resolveVerifiedUser({
        token: "bad",
        getUser: mockGetUser({ error: { message: "invalid token" } }),
      }),
      expiredToken: await auth.resolveVerifiedUser({
        token: "expired",
        getUser: mockGetUser({ error: { message: "token expired" } }),
      }),
      validToken: await auth.resolveVerifiedUser({
        token: "good",
        getUser: mockGetUser({ data: { user: { id: "user-1" } } }),
      }),
      adminNoToken: await auth.resolveAdminUser({
        token: null,
        getUser: async () => {
          capture.push("ADMIN_NO_TOKEN_CALL");
          return { data: { user: { id: "admin" } } };
        },
      }),
      adminOrdinary: await auth.resolveAdminUser({
        token: "t",
        getUser: mockGetUser({
          data: {
            user: {
              id: "u2",
              app_metadata: { role: "user" },
              user_metadata: { role: "admin" },
            },
          },
        }),
      }),
      adminAppMeta: await auth.resolveAdminUser({
        token: "t",
        getUser: mockGetUser({
          data: { user: { id: "u1", app_metadata: { role: "admin" } } },
        }),
      }),
      adminAllowlist: await auth.resolveAdminUser({
        token: "t",
        getUser: mockGetUser({
          data: { user: { id: "u9", app_metadata: {} } },
        }),
        adminUserIds: ["u9"],
      }),
      adminAal1: await auth.resolveAdminUser({
        token: "t",
        getUser: mockGetUser({
          data: { user: { id: "u1", app_metadata: { role: "admin" }, aal: "aal1" } },
        }),
        requireAal2: true,
      }),
      adminMissingAal: await auth.resolveAdminUser({
        token: "t",
        getUser: mockGetUser({
          data: { user: { id: "u1", app_metadata: { role: "admin" } } },
        }),
        requireAal2: true,
      }),
      adminAal2: await auth.resolveAdminUser({
        token: "t",
        getUser: mockGetUser({
          data: { user: { id: "u1", app_metadata: { role: "admin" }, aal: "aal2" } },
        }),
        requireAal2: true,
      }),
      adminFactors: await auth.resolveAdminUser({
        token: "t",
        getUser: mockGetUser({
          data: {
            user: {
              id: "u1",
              app_metadata: { role: "admin" },
              factors: [{ status: "verified" }],
            },
          },
        }),
        requireAal2: true,
      }),
      capture: capture.slice(),
    };
    console.log(JSON.stringify(out));
  `;
  const stdout = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", program],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        SECURITY_PATH: path.join(
          repoRoot,
          "supabase/functions/_shared/security.mjs",
        ),
        AUTH_PATH: path.join(
          repoRoot,
          "supabase/functions/_shared/auth-identity.mjs",
        ),
      },
    },
  );
  return JSON.parse(stdout.trim().split("\n").pop());
};

let shared;
beforeAll(() => {
  shared = loadSharedResults();
});

describe("Submission enable switch (remains disabled)", () => {
  test("missing/false flags reject; only explicit true enables", () => {
    expect(shared.flags[0]).toBe(false);
    expect(shared.flags[1]).toBe(false);
    expect(shared.flags[2]).toBe(false);
    expect(shared.flags[3]).toBe(false);
    expect(shared.flags[4]).toBe(false);
    expect(shared.flags[8]).toBe(false);
    expect(shared.flags[9]).toBe(false);
    expect(shared.flags[10]).toBe(false);
    expect(shared.flags[12]).toBe(false);
    expect(shared.flags[13]).toBe(false);
    expect(shared.flags[5]).toBe(true);
    expect(shared.flags[6]).toBe(true);
    expect(shared.flags[7]).toBe(true);
    expect(shared.flags[11]).toBe(true);
  });

  test("Supabase credentials alone cannot enable the browser form", () => {
    expect(script).toContain("PUBLIC_SUBMISSIONS_ENABLED");
    expect(script).toContain("runtimeConfig.publicSubmissionsEnabled === true");
    expect(script).not.toMatch(
      /publicSubmissionsEnabled\s*=\s*!!\(SUPABASE_URL/,
    );
    const generator = read("scripts/generate-runtime-config.mjs");
    expect(generator).toContain("publicSubmissionsEnabled");
    expect(generator).toMatch(/toLowerCase\(\) === "true"/);
  });

  test("Edge Function checks the switch before auth, CAPTCHA, rate limit, upload, and insert", () => {
    const handler = handlerOf(submitFunction);
    const switchIndex = handler.indexOf("isPublicSubmissionsEnabled(");
    const authIndex = handler.indexOf("resolveVerifiedUser(");
    const captchaIndex = handler.indexOf("verifyCaptcha(");
    const rateIndex = handler.indexOf("checkRateLimit(");
    const uploadIndex = handler.indexOf(".upload(");
    const insertIndex = handler.indexOf("buildApplicationRow({");
    expect(switchIndex).toBeGreaterThanOrEqual(0);
    expect(authIndex).toBeGreaterThan(switchIndex);
    expect(captchaIndex).toBeGreaterThan(authIndex);
    expect(rateIndex).toBeGreaterThan(captchaIndex);
    expect(uploadIndex).toBeGreaterThan(rateIndex);
    expect(insertIndex).toBeGreaterThan(uploadIndex);
  });

  test("production default remains false in checked-in runtime config", () => {
    expect(read("runtime-config.js")).toContain(
      '"publicSubmissionsEnabled":false',
    );
  });
});

describe("Anonymous browser authentication", () => {
  test("script.js restores/refreshes/creates an anonymous session before submission", () => {
    expect(script).toContain("/auth/v1/signup");
    expect(script).toContain("grant_type=refresh_token");
    expect(script).toContain("ensureAnonymousSession");
    expect(script).toContain("isSessionFresh");
    expect(script).toContain("AUTH_STORAGE_KEY");
    const ensureCall = script.indexOf("session = await ensureAnonymousSession()");
    const captchaRead = script.indexOf("hcaptcha.getResponse");
    const fetchCall = script.indexOf("const response = await fetch(submissionEndpoint");
    expect(ensureCall).toBeGreaterThan(-1);
    expect(ensureCall).toBeLessThan(captchaRead);
    expect(ensureCall).toBeLessThan(fetchCall);
  });

  test("script.js sends the user access token, not the publishable key", () => {
    expect(script).toContain("Authorization: `Bearer ${session.access_token}`");
    expect(script).toContain("apikey: supabasePublishableKey");
    expect(script).not.toContain(
      "Authorization: `Bearer ${supabasePublishableKey}`",
    );
  });

  test("script.js fails closed when anonymous sign-in is unavailable", () => {
    expect(script).toContain(
      "Anonymous sign-in is unavailable. Submissions are disabled.",
    );
    expect(script).toContain("clearStoredSession()");
  });
});

describe("Submission authentication and verified identity", () => {
  test("Edge Function verifies the Bearer token with Supabase Auth before any work", () => {
    expect(submitFunction).toContain("resolveVerifiedUser");
    expect(submitFunction).toContain("authSupabase.auth.getUser");
    expect(submitFunction).toContain("SUPABASE_PUBLISHABLE_KEY");
    expect(submitFunction).toContain("SUPABASE_ANON_KEY");
    expect(submitFunction).toContain("serviceSupabase");
    // The auth client uses the publishable/anon key, not the service role.
    expect(submitFunction).toContain("createClient(supabaseUrl, getAuthKey()");
  });

  test("missing/invalid/expired tokens fail closed before CAPTCHA or rate limiting", () => {
    expect(shared.missingToken).toMatchObject({
      ok: false,
      status: 401,
      error: "Unauthorized.",
    });
    expect(shared.invalidToken).toMatchObject({ ok: false, status: 401 });
    expect(shared.expiredToken).toMatchObject({ ok: false, status: 401 });
    expect(shared.validToken).toMatchObject({ ok: true });
    expect(shared.capture).not.toContain("MISSING_CALL");
    const handler = handlerOf(submitFunction);
    const authIndex = handler.indexOf("resolveVerifiedUser(");
    const captchaIndex = handler.indexOf("verifyCaptcha(");
    const rateIndex = handler.indexOf("checkRateLimit(");
    expect(authIndex).toBeGreaterThan(-1);
    expect(captchaIndex).toBeGreaterThan(authIndex);
    expect(rateIndex).toBeGreaterThan(captchaIndex);
  });

  test("rate limit identifier is the verified user ID, never a body field", () => {
    expect(shared.submissionId1).toBe("user:user-1");
    expect(shared.submissionId2).toBe("user:user-2");
    expect(shared.invalidSubmissionId).toBe("error");
    expect(shared.longSubmissionId).toBe("error");
    expect(submitFunction).toContain(
      "deriveSubmissionRateLimitIdentifier(verifiedUserId)",
    );
    expect(submitFunction).not.toMatch(/submission\.user_id/);
    expect(submitFunction).not.toMatch(/body\.user_id/);
    expect(shared.buildRow.user_id).toBe("verified-user");
    expect(shared.buildRow.sub).toBeUndefined();
    expect(shared.buildRow.extra).toBeUndefined();
    expect(shared.buildRow.photo_url).toBeNull();
    expect(shared.buildRow.photo_path).toBe("p.jpg");
    expect(shared.buildRow.photo_file_name).toBe("f.jpg");
  });

  test("multiple anonymous accounts get separate rate-limit buckets (algorithm mirror)", async () => {
    const limit = 5;
    const windowMs = 3600_000;
    const events = [];
    let chain = Promise.resolve();
    const attempt = (identifier, now) => {
      const run = () => {
        for (let i = events.length - 1; i >= 0; i -= 1) {
          if (
            events[i].identifier === identifier &&
            now - events[i].at >= windowMs
          ) {
            events.splice(i, 1);
          }
        }
        const count = events.filter(
          (event) => event.identifier === identifier,
        ).length;
        if (count >= limit) return false;
        events.push({ identifier, at: now });
        return true;
      };
      const result = chain.then(run, run);
      chain = result.catch(() => {});
      return result;
    };

    const now = Date.parse("2026-01-01T23:59:00.000Z");
    const userOne = "user:user-1";
    const userTwo = "user:user-2";

    const resultsOne = await Promise.all(
      Array.from({ length: 20 }, () => attempt(userOne, now)),
    );
    expect(resultsOne.filter(Boolean)).toHaveLength(limit);

    const resultsTwo = await Promise.all(
      Array.from({ length: 20 }, () => attempt(userTwo, now)),
    );
    expect(resultsTwo.filter(Boolean)).toHaveLength(limit);

    // Each account is limited separately, including across the hour boundary.
    expect(await attempt(userOne, now + 90_000)).toBe(false);
    expect(await attempt(userTwo, now + 90_000)).toBe(false);
    expect(await attempt(userOne, now + windowMs + 1)).toBe(true);
  });

  test("rate-limit database failure rejects submissions before upload/insert", () => {
    const handler = handlerOf(submitFunction);
    const failureIndex = handler.indexOf("Rate limiting unavailable");
    const uploadIndex = handler.indexOf(".upload(");
    const insertIndex = handler.indexOf("buildApplicationRow({");
    expect(failureIndex).toBeGreaterThanOrEqual(0);
    expect(handler).toContain("503");
    expect(failureIndex).toBeLessThan(uploadIndex);
    expect(failureIndex).toBeLessThan(insertIndex);
  });

  test("CAPTCHA failure is rejected before rate limiting and storage", () => {
    const handler = handlerOf(submitFunction);
    const captchaIndex = handler.indexOf("verifyCaptcha(");
    const failureIndex = handler.indexOf("CAPTCHA verification failed.");
    const rateIndex = handler.indexOf("checkRateLimit(");
    const uploadIndex = handler.indexOf(".upload(");
    expect(captchaIndex).toBeGreaterThan(-1);
    expect(failureIndex).toBeGreaterThan(captchaIndex);
    expect(failureIndex).toBeLessThan(rateIndex);
    expect(rateIndex).toBeLessThan(uploadIndex);
    expect(handler).toContain("400");
  });
});

describe("Administrator photo authorization and audit", () => {
  test("missing/invalid/expired admin tokens fail closed before lookup or signing", () => {
    expect(shared.adminNoToken).toMatchObject({
      ok: false,
      status: 401,
      error: "Unauthorized.",
    });
    expect(shared.capture).not.toContain("ADMIN_NO_TOKEN_CALL");
    expect(shared.invalidToken).toMatchObject({ ok: false, status: 401 });
    expect(shared.expiredToken).toMatchObject({ ok: false, status: 401 });

    const handler = handlerOf(adminFunction);
    const authIndex = handler.indexOf("resolveAdminUser(");
    const lookupIndex = handler.indexOf('.from("applications")');
    const signIndex = handler.indexOf("createSignedUrl(");
    expect(authIndex).toBeGreaterThan(-1);
    expect(lookupIndex).toBeGreaterThan(authIndex);
    expect(signIndex).toBeGreaterThan(lookupIndex);
  });

  test("ordinary authenticated users and user-editable metadata cannot retrieve photos", () => {
    expect(shared.adminOrdinary).toMatchObject({ ok: false, status: 403 });
    expect(shared.adminAppMeta).toMatchObject({ ok: true });
    expect(shared.adminAllowlist).toMatchObject({ ok: true });
    expect(adminFunction).toContain("authSupabase.auth.getUser");
    expect(adminFunction).not.toContain("supabase.auth.getUser");
    expect(adminFunction).toContain("REQUIRE_ADMIN_AAL2");
  });

  test("optional AAL2 enforcement fails closed when AAL2 is absent", () => {
    expect(shared.adminAal1).toMatchObject({ ok: false, status: 403 });
    expect(shared.adminMissingAal).toMatchObject({ ok: false, status: 403 });
    expect(shared.adminAal2).toMatchObject({ ok: true });
    expect(shared.adminFactors).toMatchObject({ ok: true });
  });

  test("per-administrator rate limiting uses a distinct admin_photo namespace", () => {
    expect(shared.adminId).toBe("admin_photo:admin-1");
    expect(adminFunction).toContain("deriveAdminRateLimitIdentifier(user.id)");
    expect(adminFunction).toContain("ADMIN_PHOTO_RATE_LIMIT_MAX");
    expect(adminFunction).toContain("ADMIN_PHOTO_RATE_LIMIT_WINDOW_SECONDS");
    expect(adminFunction).toContain("check_submission_rate_limit");
  });

  test("admin rate-limit database failure rejects before lookup/signing/audit", () => {
    const handler = handlerOf(adminFunction);
    const failureIndex = handler.indexOf("Rate limiting unavailable");
    const lookupIndex = handler.indexOf('.from("applications")');
    const signIndex = handler.indexOf("createSignedUrl(");
    expect(failureIndex).toBeGreaterThanOrEqual(0);
    expect(handler).toContain("503");
    expect(failureIndex).toBeLessThan(lookupIndex);
    expect(failureIndex).toBeLessThan(signIndex);
  });

  test("successful admin access is audited before the signed URL is returned", () => {
    const handler = handlerOf(adminFunction);
    const successIndex = handler.indexOf('outcome: "success"');
    const auditGuardIndex = handler.indexOf("if (auditError)", successIndex);
    const returnIndex = handler.indexOf("signedUrl: signedUrlData.signedUrl");
    expect(successIndex).toBeGreaterThan(-1);
    expect(auditGuardIndex).toBeGreaterThan(successIndex);
    expect(returnIndex).toBeGreaterThan(auditGuardIndex);
    expect(adminFunction).toContain("admin_photo_access_audit");
    expect(adminFunction).toContain("Access could not be recorded");
    expect(handler).toContain("503");
  });

  test("audit entries contain no tokens or signed URLs", () => {
    expect(shared.audit).toMatchObject({
      admin_user_id: "admin-1",
      application_id: 42,
      storage_path: "p.jpg",
      action: "retrieve_photo",
      outcome: "success",
    });
    expect(shared.audit.user_agent.length).toBe(255);
    expect(Object.keys(shared.audit)).not.toContain("signed_url");
    expect(Object.keys(shared.audit)).not.toContain("access_token");
    expect(shared.audit.created_at).toEqual(expect.any(String));
  });

  test("administrator endpoint uses short-lived signed URLs and no public URLs", () => {
    expect(shared.signedExpiry).toBe(300);
    expect(adminFunction).toContain("createSignedUrl");
    expect(adminFunction).not.toContain("getPublicUrl");
    expect(submitFunction).not.toContain("createSignedUrl");
    expect(submitFunction).not.toContain("getPublicUrl");
  });
});

describe("Database migrations and least privilege", () => {
  test("migration 003 adds verified user IDs and the server-only audit table", () => {
    expect(migration003).toContain("add column if not exists user_id uuid");
    expect(migration003).toContain("admin_photo_access_audit");
    expect(migration003).toContain("enable row level security");
    expect(migration003).toMatch(
      /revoke all on public\.admin_photo_access_audit\s+from public, anon, authenticated;/,
    );
    expect(migration003).toMatch(
      /grant select, insert on public\.admin_photo_access_audit to service_role;/,
    );
    expect(migration003).not.toMatch(/grant[^;]*\bto\s+(anon|authenticated|public)\b/i);
    expect(migration003).not.toMatch(/access_token|signed_url/);
    expect(schema).toContain("admin_photo_access_audit");
    expect(schema).toContain("user_id uuid");
  });

  test("rate-limit RPC remains service-role-only and the table remains private", () => {
    expect(migration002).toMatch(
      /revoke all on function public\.check_submission_rate_limit\(text, integer, integer\)\s*from public, anon, authenticated;/,
    );
    expect(migration002).toMatch(
      /grant execute on function public\.check_submission_rate_limit\(text, integer, integer\)\s*to service_role;/,
    );
    expect(migration002).toContain("set search_path = ''");
    expect(migration002).toContain("pg_advisory_xact_lock");
    expect(migration002).not.toMatch(/grant[^;]*\bto\s+(anon|authenticated|public)\b/i);
  });

  test("admin retrieval reuses the restricted rate-limit primitive", () => {
    expect(adminFunction).toContain("check_submission_rate_limit");
    expect(adminFunction).toContain("p_identifier: deriveAdminRateLimitIdentifier");
    expect(sharedAuth).toContain("admin_photo:${adminUserId}");
    expect(migration003).toMatch(/no new public execution grant/i);
  });
});

describe("Origin allowlist", () => {
  test("allowlist parsing rejects wildcards and malformed entries", () => {
    expect(shared.origins).toEqual([
      "https://app.example.com",
      "http://localhost:4173",
    ]);
    expect(shared.emptyOrigins).toEqual([]);
    expect(shared.missingOrigins).toEqual([]);
    expect(shared.originOk).toBe(true);
    expect(shared.originBad).toBe(false);
    expect(shared.originNone).toBe(false);
    expect(shared.originWildcard).toBe(false);
  });

  test("no permissive production default remains and missing config fails closed", () => {
    expect(submitFunction).not.toContain("127.0.0.1:4173");
    expect(submitFunction).not.toMatch(/ALLOWED_ORIGINS[^;\n]*\|\|\s*"http/);
    expect(submitFunction).not.toContain('"Access-Control-Allow-Origin": "*"');
    const handler = handlerOf(submitFunction);
    expect(handler).toContain("allowedOrigins.length === 0");
    expect(handler).toContain("Server origin allowlist is not configured.");
    expect(handler).toContain("403");
  });
});

describe("Configuration documentation separation", () => {
  const envExample = read(".env.example");
  const readme = read("README.md");
  const serverSection = envExample.slice(
    envExample.indexOf("SUPABASE SERVER SECRETS"),
    envExample.indexOf("VERCEL PUBLIC VARIABLES"),
  );
  const vercelSection = envExample.slice(
    envExample.indexOf("VERCEL PUBLIC VARIABLES"),
  );

  test(".env.example separates server secrets from Vercel public variables", () => {
    expect(envExample).toContain("SUPABASE SERVER SECRETS");
    expect(envExample).toContain("VERCEL PUBLIC VARIABLES");
    expect(serverSection).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(serverSection).toContain("HCAPTCHA_SECRET_KEY");
    expect(serverSection).toContain("ALLOWED_ORIGINS");
    expect(serverSection).toContain("PUBLIC_SUBMISSIONS_ENABLED=false");
    expect(serverSection).toContain("SUPABASE_PUBLISHABLE_KEY");
    expect(vercelSection).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(vercelSection).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(vercelSection).toContain("HCAPTCHA_SITE_KEY");
    expect(vercelSection).toContain("PUBLIC_SUBMISSIONS_ENABLED=false");
  });

  test("server secrets never appear in the Vercel public section", () => {
    expect(vercelSection).not.toContain("SUPABASE_SERVICE_ROLE_KEY=");
    expect(vercelSection).not.toContain("HCAPTCHA_SECRET_KEY=");
    expect(vercelSection).not.toContain("ALLOWED_ORIGINS=");
  });

  test("no production hostname is invented", () => {
    expect(envExample).not.toContain(".vercel.app");
    expect(readme).not.toContain(".vercel.app");
  });

  test("README documents anonymous auth, AAL2, audit logging, and rate-limit limits", () => {
    expect(readme).toContain("anonymous");
    expect(readme).toContain("AAL2");
    expect(readme).toContain("admin_photo_access_audit");
    expect(readme).toContain("not a per-user");
    expect(readme).toContain("CF-Connecting-IP");
    expect(readme).toContain("PUBLIC_SUBMISSIONS_ENABLED=false");
    expect(readme).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(readme).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  });
});

describe("Production build output inspection", () => {
  const walk = (dir, base = dir, out = []) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, base, out);
      } else {
        out.push(path.relative(base, full).split(path.sep).join("/"));
      }
    }
    return out;
  };

  const runBuild = (envExtra) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "work-dist-"));
    try {
      for (const asset of ["index.html", "styles.css", "script.js"]) {
        fs.copyFileSync(path.join(repoRoot, asset), path.join(tmp, asset));
      }
      fs.mkdirSync(path.join(tmp, "scripts"), { recursive: true });
      fs.copyFileSync(
        path.join(repoRoot, "scripts/build-dist.mjs"),
        path.join(tmp, "scripts/build-dist.mjs"),
      );
      execFileSync(
        process.execPath,
        [path.join(tmp, "scripts/build-dist.mjs")],
        { cwd: tmp, env: { ...envExtra }, encoding: "utf8" },
      );
      const files = walk(path.join(tmp, "dist")).sort();
      const contents = files
        .map((file) => fs.readFileSync(path.join(tmp, "dist", file), "utf8"))
        .join("\n");
      const runtimeConfig = JSON.parse(
        fs
          .readFileSync(path.join(tmp, "dist/runtime-config.js"), "utf8")
          .replace(/^window\.__WORK_OPPORTUNITY_CONFIG__ = /, "")
          .replace(/;\s*$/, ""),
      );
      return { files, contents, runtimeConfig };
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };

  test("dist contains only the expected public assets and no secrets", () => {
    const { files, contents } = runBuild({});
    expect(files).toEqual([
      "index.html",
      "runtime-config.js",
      "script.js",
      "styles.css",
    ]);
    for (const forbidden of [
      "SUPABASE_SERVICE_ROLE_KEY",
      "SUPABASE_SECRET_KEYS",
      "HCAPTCHA_SECRET",
      "sb_secret",
      "BEGIN PRIVATE KEY",
      "__tests__",
      "supabase/functions",
      "migrations",
    ]) {
      expect(contents).not.toContain(forbidden);
    }
  });

  test("production build keeps submissions disabled without the switch", () => {
    const { runtimeConfig } = runBuild({
      NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
    });
    expect(runtimeConfig.publicSubmissionsEnabled).toBe(false);
  });
});
