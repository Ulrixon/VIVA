#!/usr/bin/env bash
# Pre-PR check for backend API changes.
#
#   export API="https://viva-dev-api.<account-subdomain>.workers.dev"
#   backend/scripts/deploy.sh                  # deploy the committed backend first
#   backend/scripts/pre-pr-check.sh <task-id>  # e.g. 1.3 runs acceptance/task-1.3.sh
#
# Prints a Markdown report (also saved to backend/.pre-pr/report.md) to paste
# into the PR description. Exits non-zero if any check fails.
set -uo pipefail

cd "$(dirname "$0")/.."

task="${1:-}"
criteria="acceptance/task-${task}.sh"
if [ -z "$task" ] || [ ! -f "$criteria" ]; then
  echo "usage: $0 <task-id>   (reads backend/acceptance/task-<task-id>.sh)" >&2
  echo "available: $(ls acceptance | sed 's/^task-//; s/\.sh$//' | tr '\n' ' ')" >&2
  exit 2
fi
if [ -z "${API:-}" ]; then
  echo "Set API first, e.g. export API=https://viva-dev-api.<account-subdomain>.workers.dev" >&2
  exit 2
fi
API="${API%/}"

mkdir -p .pre-pr
rows=.pre-pr/rows.md
: > "$rows"
failed=0
# The deployed version is the last commit that changed backend/, so commits
# touching only docs or memory-bank/ do not require a redeploy.
sha=$(git log -1 --format=%h -- .)
head=$(git rev-parse --short HEAD)

# record STATUS CHECK DETAILS  (STATUS is ✅, ⚠️ or ❌)
record() {
  local details
  details=$(printf '%s' "$3" | tr '\n' ' ' | sed 's/|/\\|/g')
  printf '| %s | %s | %s |\n' "$1" "$2" "$details" >> "$rows"
  printf '%s %s: %s\n' "$1" "$2" "$3" >&2
  if [ "$1" = "❌" ]; then failed=1; fi
}

section() {
  printf '| | **%s** | |\n' "$1" >> "$rows"
  printf '\n== %s ==\n' "$1" >&2
}

# expect METHOD PATH STATUS JQ_FILTER DESCRIPTION
# Calls the deployed API. A non-empty JQ_FILTER must evaluate to true against
# the response body, which also requires the body to be JSON. In filters, $sha
# is the last commit that changed backend/.
expect() {
  local method=$1 path=$2 want=$3 filter=$4 desc=$5 body code detail
  body=$(mktemp)
  code=$(curl -s -o "$body" -w '%{http_code}' -X "$method" --max-time 30 "$API$path")
  detail="$method $path → $code $(head -c 200 "$body")"
  if [ "$code" != "$want" ]; then
    record "❌" "$desc" "expected $want; got $detail"
  elif [ -n "$filter" ] && ! jq -e --arg sha "$sha" "$filter" "$body" > /dev/null 2>&1; then
    record "❌" "$desc" "body check \`$filter\` failed; got $detail"
  else
    record "✅" "$desc" "$detail"
  fi
  rm -f "$body"
}

# ---------------------------------------------------------------------------
section "A. Correctness"

if [ -n "$(git status --porcelain -- .)" ]; then
  record "⚠️" "Working tree clean" "uncommitted changes under backend/; results may not match the PR"
fi

if uv run pytest -q > .pre-pr/pytest.log 2>&1; then
  record "✅" "Unit tests (pytest)" "$(tail -1 .pre-pr/pytest.log)"
else
  record "❌" "Unit tests (pytest)" "$(tail -1 .pre-pr/pytest.log); see backend/.pre-pr/pytest.log"
fi

# Task-specific acceptance criteria against the deployed Worker.
# shellcheck source=/dev/null
. "$criteria"

# ---------------------------------------------------------------------------
section "D. Operations"

if [ -f .pre-pr/deploy.log ] && [ -f .pre-pr/deployed-sha ]; then
  deployed=$(cat .pre-pr/deployed-sha)
  version_id=$(grep -o 'Current Version ID: [^ ]*' .pre-pr/deploy.log | tail -1 | cut -d' ' -f4)
  if [ "$deployed" = "$sha" ]; then
    record "✅" "Deployed version is current" "backend commit \`$sha\`, Worker version \`${version_id:-unknown}\`"
  else
    record "❌" "Deployed version is current" "last deploy was \`$deployed\` but the latest backend commit is \`$sha\`; run scripts/deploy.sh"
  fi

  startup_ms=$(grep -o 'Worker Startup Time: [0-9]*' .pre-pr/deploy.log | tail -1 | grep -o '[0-9]*$')
  if [ -z "$startup_ms" ]; then
    record "⚠️" "Startup time" "not reported in the last deploy output"
  elif [ "$startup_ms" -gt 1000 ]; then
    record "⚠️" "Startup time" "$startup_ms ms, above the 1000 ms Workers limit (Python Workers snapshot at deploy, so compare with earlier PRs)"
  else
    record "✅" "Startup time" "$startup_ms ms (limit 1000 ms)"
  fi
else
  record "❌" "Deployed version is current" "no deploy record; run scripts/deploy.sh"
fi

if uv run pywrangler deploy --dry-run --outdir .pre-pr/dist > .pre-pr/dry-run.log 2>&1; then
  upload=$(grep -o 'Total Upload: .*' .pre-pr/dry-run.log | tail -1)
  mib=$(echo "$upload" | awk '{ v = $3; if ($4 == "KiB") v /= 1024; printf "%.2f", v }')
  pct=$(awk -v m="$mib" 'BEGIN { printf "%.0f", m / 64 * 100 }')
  if awk -v m="$mib" 'BEGIN { exit !(m > 64) }'; then
    status="❌"
  elif [ "$pct" -ge 75 ]; then
    status="⚠️"
  else
    status="✅"
  fi
  record "$status" "Bundle size" "$mib MiB uncompressed = $pct% of the 64 MiB limit ($upload)"
else
  record "❌" "Bundle size" "dry-run failed; see backend/.pre-pr/dry-run.log"
fi

observability=$(uv run python - <<'PY'
import json, re
text = open("wrangler.jsonc").read()
text = re.sub(r'(?m)^\s*//.*$|\s+//[^"\n]*$', "", text)
obs = json.loads(text).get("observability", {})
print(obs.get("enabled") is True, obs.get("head_sampling_rate", 1))
PY
)
read -r obs_enabled obs_rate <<< "$observability"
if [ "$obs_enabled" = "True" ]; then
  record "✅" "Workers Logs enabled in wrangler.jsonc" "observability.enabled = true, head_sampling_rate = $obs_rate"
else
  record "❌" "Workers Logs enabled in wrangler.jsonc" "add \"observability\": { \"enabled\": true } and redeploy"
fi

times=$(for _ in $(seq 1 10); do
  curl -s -o /dev/null -w '%{time_total}\n' --max-time 30 "$API/health"
done)
first=$(echo "$times" | head -1)
warm_median=$(echo "$times" | tail -n +2 | sort -n | awk '{ a[NR] = $1 } END { print a[int((NR + 1) / 2)] }')
warm_max=$(echo "$times" | tail -n +2 | sort -n | tail -1)
if awk -v m="$warm_median" 'BEGIN { exit !(m > 1) }'; then
  status="⚠️"
else
  status="✅"
fi
record "$status" "Latency, 10 × GET /health" "first ${first}s (cold if the Worker was idle), warm median ${warm_median}s, warm max ${warm_max}s"

# ---------------------------------------------------------------------------
{
  echo "## Backend pre-PR check"
  echo
  echo "Task $task · backend commit \`$sha\` (HEAD \`$head\`) · \`$API\` · $(date '+%Y-%m-%d %H:%M %Z')"
  echo
  echo "| | Check | Details |"
  echo "|---|---|---|"
  cat "$rows"
} > .pre-pr/report.md
rm -f "$rows"

echo >&2
cat .pre-pr/report.md
exit "$failed"
