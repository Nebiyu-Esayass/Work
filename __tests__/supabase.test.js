const fs = require("fs");
const path = require("path");

const repoRoot = path.join(__dirname, "..");

describe("Supabase client configuration", () => {
  test("lib/supabaseClient.js uses NEXT_PUBLIC env var names", () => {
    const content = fs.readFileSync(
      path.join(repoRoot, "lib/supabaseClient.js"),
      "utf8"
    );
    expect(content).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(content).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    expect(content).toContain("createClient");
    expect(content).toContain("@supabase/supabase-js");
    // Should NOT contain old-style env var assignments
    expect(content).not.toContain("process.env.SUPABASE_URL");
    expect(content).not.toContain("process.env.SUPABASE_ANON_KEY");
  });

  test("script.js does not contain hardcoded Supabase credentials", () => {
    const content = fs.readFileSync(path.join(repoRoot, "script.js"), "utf8");
    expect(content).not.toContain("sb_publishable");
    expect(content).not.toContain("vkkezwntacfzyctveerm");
    expect(content).not.toContain("yhfeywwxdonbzuoibukk");
    expect(content).not.toContain("https://vkkezwntacfzyctveerm.supabase.co");
    expect(content).not.toContain("https://yhfeywwxdonbzuoibukk.supabase.co");
    // Should use env vars only
    expect(content).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(content).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  });

  test("script.js does not contain Cloudflare Turnstile references", () => {
    const content = fs.readFileSync(path.join(repoRoot, "script.js"), "utf8");
    expect(content).not.toContain("turnstile");
    expect(content).not.toContain("cloudflare");
    expect(content).not.toContain("challenges.cloudflare.com");
  });

  test("index.html does not contain Turnstile container", () => {
    const content = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
    expect(content).not.toContain("turnstile-container");
    expect(content).not.toContain("turnstile-widget");
    expect(content).not.toContain("data-sitekey");
  });

  test("index.html includes charset and viewport meta tags", () => {
    const content = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
    expect(content).toContain("charset=\"UTF-8\"");
    expect(content).toContain('name="viewport"');
  });

  test("index.html loads runtime configuration before the submission script", () => {
    const content = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
    expect(content.indexOf("runtime-config.js")).toBeGreaterThanOrEqual(0);
    expect(content.indexOf("runtime-config.js")).toBeLessThan(
      content.indexOf("script.js")
    );
  });

  test("each datalist field has a dedicated result element", () => {
    const content = fs.readFileSync(path.join(repoRoot, "index.html"), "utf8");
    const fields = {
      birthplace: "birthplace-options",
      region: "region-options",
      zone: "zone-options",
      district: "district-options",
    };
    Object.entries(fields).forEach(([fieldId, listId]) => {
      expect(content).toContain(`id="${fieldId}"`);
      expect(content).toContain(`list="${listId}"`);
      expect(content).toContain(`id="${fieldId}-result"`);
    });
  });

  test("script.js checks each datalist field independently", () => {
    const content = fs.readFileSync(path.join(repoRoot, "script.js"), "utf8");
    expect(content).toContain('"birthplace"');
    expect(content).toContain('"region"');
    expect(content).toContain('"zone"');
    expect(content).toContain('"district"');
    expect(content).toContain("updateListFieldResult");
    expect(content).toContain("Custom location accepted.");
  });

  test("script.js sends the verified user token to the submit function", () => {
    const content = fs.readFileSync(path.join(repoRoot, "script.js"), "utf8");
    expect(content).toContain("Authorization: `Bearer ${session.access_token}`");
    expect(content).toContain("apikey: supabasePublishableKey");
    expect(content).not.toContain(
      "Authorization: `Bearer ${supabasePublishableKey}`",
    );
    expect(content).toContain("__WORK_OPPORTUNITY_CONFIG__");
  });

  test("Next.js uses the proxy convention", () => {
    expect(fs.existsSync(path.join(repoRoot, "proxy.ts"))).toBe(true);
    expect(fs.existsSync(path.join(repoRoot, "middleware.ts"))).toBe(false);
    const content = fs.readFileSync(path.join(repoRoot, "proxy.ts"), "utf8");
    expect(content).toContain("export async function proxy");
  });

  test("_headers file exists with security headers", () => {
    const content = fs.readFileSync(path.join(repoRoot, "_headers"), "utf8");
    expect(content).toContain("X-Content-Type-Options");
    expect(content).toContain("X-Frame-Options");
    expect(content).toContain("Content-Security-Policy");
    expect(content).toContain("Strict-Transport-Security");
  });

  test(".gitignore excludes .env", () => {
    const content = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
    expect(content).toContain(".env");
  });

  test(".env.example uses NEXT_PUBLIC prefixed variables", () => {
    const content = fs.readFileSync(
      path.join(repoRoot, ".env.example"),
      "utf8"
    );
    expect(content).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(content).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    // Should NOT contain old-style (non-NEXT_PUBLIC) env var names
    expect(content).not.toMatch(/^SUPABASE_URL=/m);
    expect(content).not.toMatch(/^SUPABASE_ANON_KEY=/m);
  });
});
