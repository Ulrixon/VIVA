#!/usr/bin/env node

// Run with a repository-admin GITHUB_TOKEN or GH_TOKEN. The token is never
// printed or stored. Use --check for a read-only verification.
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token) {
  console.error("A GitHub token with Administration: write for Ulrixon/VIVA is required.");
  process.exit(1);
}

const checkOnly = process.argv.includes("--check");
const base = "https://api.github.com/repos/Ulrixon/VIVA";
const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
  "User-Agent": "VIVA-main-protection",
  "X-GitHub-Api-Version": "2026-03-10",
};

async function request(method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

function isProtected(data) {
  return (
    data.required_pull_request_reviews?.required_approving_review_count === 1 &&
    data.required_pull_request_reviews?.dismiss_stale_reviews === true &&
    data.required_pull_request_reviews?.require_last_push_approval === true &&
    data.enforce_admins?.enabled === true &&
    data.allow_force_pushes?.enabled !== true &&
    data.allow_deletions?.enabled !== true &&
    !(data.required_pull_request_reviews?.bypass_pull_request_allowances?.users?.length > 0) &&
    !(data.required_pull_request_reviews?.bypass_pull_request_allowances?.teams?.length > 0) &&
    !(data.required_pull_request_reviews?.bypass_pull_request_allowances?.apps?.length > 0)
  );
}

try {
  const repo = await request("GET", "");
  if (repo.status !== 200) {
    throw new Error(`Repository access failed (HTTP ${repo.status}); authenticate to the private repository first.`);
  }
  if (repo.data.default_branch !== "main") {
    throw new Error(`Expected main as the default branch, found ${repo.data.default_branch || "unknown"}.`);
  }
  if (repo.data.permissions?.admin !== true) {
    throw new Error("The current GitHub identity does not have repository-admin permission.");
  }

  const path = "/branches/main/protection";
  let protection = await request("GET", path);
  if (protection.status === 404 && !checkOnly) {
    protection = await request("PUT", path, {
      required_status_checks: null,
      enforce_admins: true,
      required_pull_request_reviews: {
        dismiss_stale_reviews: true,
        require_code_owner_reviews: false,
        required_approving_review_count: 1,
        require_last_push_approval: true,
      },
      restrictions: null,
      allow_force_pushes: false,
      allow_deletions: false,
    });
    if (protection.status !== 200) {
      throw new Error(`GitHub rejected branch protection (HTTP ${protection.status}): ${protection.data.message || "unknown error"}`);
    }
    protection = await request("GET", path);
  }
  if (protection.status !== 200) {
    throw new Error(`Could not verify main branch protection (HTTP ${protection.status}): ${protection.data.message || "unknown error"}`);
  }
  if (!isProtected(protection.data)) {
    throw new Error("Existing main protection differs from the requested policy; review it before changing any current rules.");
  }
  console.log("Verified: main requires a PR and one fresh teammate approval; admin bypass, force pushes, and deletion are disabled.");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
