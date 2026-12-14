import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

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
};

const output = `window.__WORK_OPPORTUNITY_CONFIG__ = ${JSON.stringify(
  config,
)};\n`;

await writeFile(resolve("runtime-config.js"), output, "utf8");
