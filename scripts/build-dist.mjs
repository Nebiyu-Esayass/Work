import { readFile, writeFile, rm, mkdir, copyFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const repoRoot = resolve(".");
const distDir = join(repoRoot, "dist");

// Only these production assets are copied into the deployable output.
// Anything not listed here is intentionally excluded (environment files,
// tests, SQL, source-only configuration, etc.).
const productionAssets = ["index.html", "styles.css", "script.js"];

const loadEnvFile = async (fileName) => {
  try {
    const contents = await readFile(resolve(fileName), "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/i);
      if (!match || process.env[match[1]]) {
        continue;
      }
      const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
      process.env[match[1]] = value;
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
};

await loadEnvFile(".env");
await loadEnvFile(".env.local");

const config = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  supabasePublishableKey:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "",
  hcaptchaSiteKey: process.env.HCAPTCHA_SITE_KEY || "",
  // Independent enable switch: only the exact value "true" enables the
  // browser form. Supabase credentials alone never enable submissions,
  // and the production default is false. Keep in sync with
  // scripts/generate-runtime-config.mjs.
  publicSubmissionsEnabled:
    String(process.env.PUBLIC_SUBMISSIONS_ENABLED || "")
      .trim()
      .toLowerCase() === "true",
};

await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });

for (const asset of productionAssets) {
  await copyFile(join(repoRoot, asset), join(distDir, asset));
}

const output = `window.__WORK_OPPORTUNITY_CONFIG__ = ${JSON.stringify(
  config,
)};\n`;
await writeFile(join(distDir, "runtime-config.js"), output, "utf8");

console.log(`Build complete: ${distDir}/`);
console.log(`  Assets: ${productionAssets.join(", ")}`);
console.log(`  runtime-config.js generated (supabaseUrl=${Boolean(config.supabaseUrl)}, hcaptchaSiteKey=${Boolean(config.hcaptchaSiteKey)}, publicSubmissionsEnabled=${config.publicSubmissionsEnabled})`);
