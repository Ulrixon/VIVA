# Sprint 2 task 9.3: POST /UploadUrl (docs/api/upload-contract.md sections 5 and 6).
# Sourced by scripts/pre-pr-check.sh; see expect() there.
# expect() cannot send headers or a body, so the signed-in flow (200 with a signed
# uploadId, presigned PUT accepted, wrong size rejected by R2) is covered by pytest
# (tests/test_upload_url.py, tests/test_upload_token.py) and the live test in the PR.

# "A caller without a valid token is rejected before the exam is checked."
expect POST /UploadUrl 401 '.detail != null' \
  "POST /UploadUrl without a token is 401"

# The contract fixes the method as POST (team decision T1).
expect GET /UploadUrl 405 '' \
  "GET /UploadUrl is 405 (the route is POST only)"
