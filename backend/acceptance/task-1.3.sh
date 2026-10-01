# Sprint 1 task 1.3: FastAPI on Cloudflare Python Workers with /health.
# Sourced by scripts/pre-pr-check.sh; see expect() there. $sha is the last commit that changed backend/.

# "When GET /health is called on the deployed Worker, it returns 200 and the build version."
expect GET /health 200 '.status == "ok" and .version == $sha' \
  "GET /health returns 200 and the build version"

# "When a route that does not exist is called, it returns 404, not a Worker crash."
expect GET /does-not-exist 404 '.detail == "Not Found"' \
  "Unknown route returns JSON 404, not a crash"
