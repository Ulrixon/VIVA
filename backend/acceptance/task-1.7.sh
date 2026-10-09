# Sprint 1 task 1.7: GitHub Actions deploys the backend to Workers on merge to main.
# Run after the PR is merged and the Backend deploy workflow has finished.
# Sourced by scripts/pre-pr-check.sh; $sha is the last commit that changed backend/.

# "Merge a backend change and show the new /health build version."
expect GET /health 200 '.status == "ok" and .version == $sha' \
  "After merge, GET /health reports the merged backend version"
