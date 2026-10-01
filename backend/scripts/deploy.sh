#!/usr/bin/env bash
# Deploy the committed backend to Cloudflare with BUILD_VERSION set to HEAD.
# Saves the output to backend/.pre-pr/ for scripts/pre-pr-check.sh.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain -- .)" ]; then
  echo "Commit or stash backend/ changes first: BUILD_VERSION must match a commit." >&2
  exit 1
fi

sha=$(git rev-parse --short HEAD)
mkdir -p .pre-pr
uv run pywrangler deploy --var "BUILD_VERSION:$sha" 2>&1 | tee .pre-pr/deploy.log
echo "$sha" > .pre-pr/deployed-sha
