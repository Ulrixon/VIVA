#!/usr/bin/env bash
# Create the two synthetic accounts for the end-to-end test (task 18.1)
# through the Supabase Auth Admin API, already confirmed. Then run
# database/seed_e2e_data.sql in the SQL Editor to set roles and the course.
#
# Uses the Admin API, not SQL, because inserting into auth.users by hand
# skips the identities row and other fields Supabase Auth needs.
#
# Usage: database/create_e2e_users.sh
#   Prompts for the project URL, the service role key and each password.
#   Nothing is echoed or saved. Accounts that already exist are skipped.
set -euo pipefail

read -r -p "Supabase project URL (https://<ref>.supabase.co): " SUPABASE_URL
read -r -s -p "Secret key (sb_secret_...) or legacy service_role key (hidden): " SERVICE_KEY; echo
SERVICE_KEY="${SERVICE_KEY//[[:space:]]/}"
SUPABASE_URL="${SUPABASE_URL%/}"

create_user() {
  local email="$1" full_name="$2" role="$3" password status
  read -r -s -p "Password for $email (hidden): " password; echo

  # Build the JSON in Python so any character in the password is escaped.
  local body
  body="$(EMAIL="$email" PASSWORD="$password" FULL_NAME="$full_name" ROLE="$role" python3 -c '
import json, os
print(json.dumps({
    "email": os.environ["EMAIL"],
    "password": os.environ["PASSWORD"],
    "email_confirm": True,
    "user_metadata": {"full_name": os.environ["FULL_NAME"]},
    "app_metadata": {"role": os.environ["ROLE"]},
}))')"

  # The key goes to curl on stdin, so it never appears in the process list.
  # A legacy service_role key is a JWT and also goes in Authorization; a new
  # sb_secret_ key is not a JWT and is rejected there, so it goes in apikey only.
  local headers
  headers="$(printf 'header = "apikey: %s"' "$SERVICE_KEY")"
  if [[ "$SERVICE_KEY" == eyJ* ]]; then
    headers+=$'\n'"$(printf 'header = "Authorization: Bearer %s"' "$SERVICE_KEY")"
  fi
  status="$(printf '%s\n' "$headers" |
    curl -sS -K - -o /dev/null -w '%{http_code}' \
      -X POST "$SUPABASE_URL/auth/v1/admin/users" \
      -H 'Content-Type: application/json' \
      --data-binary @<(printf '%s' "$body"))"

  case "$status" in
    200|201) echo "Created $email" ;;
    422)     echo "Skipped $email (already exists, or the password is too weak)" ;;
    401|403) echo "Failed $email: the service role key was rejected" >&2; return 1 ;;
    *)       echo "Failed $email: HTTP $status" >&2; return 1 ;;
  esac
}

create_user viva.e2e.instructor@vt.edu "E2E Instructor" instructor
create_user viva.e2e.student@vt.edu    "E2E Student"    student

echo "Next: run database/seed_e2e_data.sql in the SQL Editor."
