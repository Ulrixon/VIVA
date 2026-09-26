#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Cloudflare's Terraform provider does not currently expose the dollar-based
// billing_budget_alert filter, so these alerts are managed through the API.
const accountId = "9e218d6992d11d516d1047fae094426d";
const recipient = "cchengshun@vt.edu";
const thresholds = ["1", "5", "10"];

let token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
  let envContents;
  try {
    envContents = readFileSync(envPath, "utf8");
  } catch {
    console.error("Missing repository-root .env file.");
    process.exit(1);
  }
  const line = envContents
    .split(/\r?\n/)
    .map((item) => item.match(/^\s*(?:export\s+)?Cloudflare_API_Token\s*=\s*(.*?)\s*$/))
    .find(Boolean);
  token = line?.[1];
  if (
    token?.length >= 2 &&
    ((token.startsWith('"') && token.endsWith('"')) ||
      (token.startsWith("'") && token.endsWith("'")))
  ) {
    token = token.slice(1, -1);
  }
}
if (!token) {
  console.error("Missing Cloudflare API token; its value is never printed.");
  process.exit(1);
}

const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/alerting/v3/policies`;
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

async function request(method, body) {
  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.success === false) {
    const codes = (json.errors || []).map((error) => error.code).filter(Boolean);
    throw new Error(`${method} billing alert failed: HTTP ${response.status}; codes: ${codes.join(", ") || "none"}`);
  }
  return json.result;
}

try {
  const policies = await request("GET");
  if (!Array.isArray(policies)) {
    throw new Error("Cloudflare returned an unexpected policy-list shape; no alert was created.");
  }
  for (const threshold of thresholds) {
    const alertName = `VIVA $${threshold} usage budget alert`;
    const matching = policies.find(
      (policy) =>
        policy.alert_type === "billing_budget_alert" &&
        policy.enabled &&
        policy.filters?.total_spend_dollars?.map(String).includes(threshold) &&
        policy.mechanisms?.email?.some((item) => item.id?.toLowerCase() === recipient),
    );
    if (matching) {
      console.log(`The $${threshold} budget alert already exists (policy ${matching.id}).`);
      continue;
    }
    const sameName = policies.find((policy) => policy.name === alertName);
    if (sameName) {
      throw new Error(`Policy ${sameName.id} already uses the name ${alertName} with different settings; review it manually.`);
    }

    const created = await request("POST", {
      name: alertName,
      description: `Email when account-wide usage-based spend crosses $${threshold} in a billing cycle; informational, not a spending cap.`,
      alert_type: "billing_budget_alert",
      enabled: true,
      filters: { total_spend_dollars: [threshold] },
      mechanisms: { email: [{ id: recipient }] },
    });
    console.log(`Created $${threshold} budget alert for ${recipient} (policy ${created?.id || "unknown"}).`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
