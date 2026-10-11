# Sprint 1 task 4.5: backend auth dependencies (current_user, require_account_role).
# expect() cannot send headers, and no deployed route uses auth yet, so the 401/403/503
# cases are covered by pytest (tests/test_auth.py), not here.

expect GET /health 200 '.status == "ok"' \
  "Public /health still needs no token"
