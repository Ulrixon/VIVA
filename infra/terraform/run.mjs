#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Read the repository's local .env as data, never as shell commands.
const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
let contents;
try {
  contents = readFileSync(envPath, "utf8");
} catch {
  console.error("Missing root .env file. See infra/terraform/README.md.");
  process.exit(1);
}

const values = new Map();
for (const line of contents.split(/\r?\n/)) {
  const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!match) continue;
  let value = match[2];
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1);
  }
  values.set(match[1], value);
}

const cloudflareToken = process.env.CLOUDFLARE_API_TOKEN || values.get("Cloudflare_API_Token");
const supabaseToken = process.env.SUPABASE_ACCESS_TOKEN || values.get("Supabase_Key");
if (!cloudflareToken || !supabaseToken) {
  console.error(".env must contain Cloudflare_API_Token and Supabase_Key; values are never printed.");
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Usage: node run.mjs <terraform command> [arguments...]");
  process.exit(1);
}

const child = spawnSync(process.env.TERRAFORM_BIN || "terraform", args, {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: {
    ...process.env,
    CLOUDFLARE_API_TOKEN: cloudflareToken,
    SUPABASE_ACCESS_TOKEN: supabaseToken,
  },
  stdio: "inherit",
});

if (child.error) {
  console.error("Could not run Terraform:", child.error.message);
  process.exit(1);
}
process.exit(child.status ?? 1);
