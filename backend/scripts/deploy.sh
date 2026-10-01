#!/usr/bin/env bash
# Deploy the committed backend to Cloudflare. BUILD_VERSION is the last commit
# that changed backend/, so docs-only commits do not require a redeploy.
# Saves the output to backend/.pre-pr/ for scripts/pre-pr-check.sh.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain -- .)" ]; then
  echo "Commit or stash backend/ changes first: BUILD_VERSION must match a commit." >&2
  exit 1
fi

sha=$(git log -1 --format=%h -- .)
mkdir -p .pre-pr
uv run pywrangler deploy --var "BUILD_VERSION:$sha" 2>&1 | tee .pre-pr/deploy.log
echo "$sha" > .pre-pr/deployed-sha
