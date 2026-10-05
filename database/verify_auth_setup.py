#!/usr/bin/env python3
"""Verify the VIVA Supabase Auth setup against its acceptance criteria.

Logs in as each seeded test user, the same way the frontend will, and checks:

  1. The account role is stored and readable from the login token
     (app_metadata.role in the signed JWT).
  2. A user sees only the courses they are enrolled in. A student who is
     not enrolled in a course gets nothing back for it.
  3. A user sees only their own profile row.

Uses the anon key and each user's own token, so Row Level Security applies
exactly as it will for real users. Never uses the service role key.

Run after database/seed_dev_data.py. Exits with status 1 if any check fails,
so it can also run in CI.

Environment variables
    SUPABASE_URL       API URL (local: http://127.0.0.1:54321)
    SUPABASE_ANON_KEY  Anon (public) key
    SEED_PASSWORD      Password of the seeded users; defaults to the local
                       dev password, as in seed_dev_data.py

Uses only the Python standard library.
"""

from __future__ import annotations

import base64
import json
import os
import sys
import urllib.error
import urllib.request

LOCAL_DEV_PASSWORD = "VivaDev!2026"
TEST_COURSE_CODE = "CS 4520"

# (email, expected account role, expected number of visible courses)
EXPECTED = [
    ("viva.admin@vt.edu",      "admin",      0),
    ("viva.instructor@vt.edu", "instructor", 1),
    ("viva.ta@vt.edu",         "student",    1),
    ("viva.student1@vt.edu",   "student",    1),
    ("viva.student2@vt.edu",   "student",    1),
    ("viva.outsider@vt.edu",   "student",    0),
]


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    sys.exit(1)


def call(url: str, anon_key: str, method: str = "GET", body: dict | None = None,
         token: str | None = None) -> tuple[int, object]:
    headers = {
        "apikey": anon_key,
        "Authorization": f"Bearer {token or anon_key}",
        "Content-Type": "application/json",
    }
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
            return resp.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as err:
        raw = err.read()
        try:
            return err.code, json.loads(raw) if raw else None
        except json.JSONDecodeError:
            return err.code, raw.decode(errors="replace")
    except urllib.error.URLError as err:
        fail(f"Cannot reach {url}: {err.reason}")
        raise


def jwt_claims(token: str) -> dict:
    """Read the token's claims. The signature is checked by Supabase, which
    issued the token; this script only inspects what the backend will read."""
    payload = token.split(".")[1]
    payload += "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload))


def main() -> None:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    anon = os.environ.get("SUPABASE_ANON_KEY", "")
    if not url or not anon:
        fail("SUPABASE_URL and SUPABASE_ANON_KEY must be set.")
    password = os.environ.get("SEED_PASSWORD") or LOCAL_DEV_PASSWORD

    print(f"Verifying auth setup at {url}\n")
    header = f"{'User':26} {'Role in token':14} {'Courses seen':13} {'Profiles seen':14} Result"
    print(header)
    print("-" * len(header))

    failures = 0
    for email, want_role, want_courses in EXPECTED:
        status, data = call(f"{url}/auth/v1/token?grant_type=password", anon, "POST",
                            {"email": email, "password": password})
        if status != 200 or not isinstance(data, dict):
            print(f"{email:26} login failed ({status}): {data}")
            failures += 1
            continue
        token = data["access_token"]

        role = (jwt_claims(token).get("app_metadata") or {}).get("role") or "(none)"

        status, courses = call(f"{url}/rest/v1/courses?select=id,code", anon, token=token)
        n_courses = len(courses) if status == 200 and isinstance(courses, list) else -1
        sees_test_course = n_courses > 0 and any(c.get("code") == TEST_COURSE_CODE for c in courses)

        status, profiles = call(f"{url}/rest/v1/users?select=email", anon, token=token)
        n_profiles = len(profiles) if status == 200 and isinstance(profiles, list) else -1
        own_profile_only = n_profiles == 1 and profiles[0].get("email") == email

        ok = (role == want_role
              and n_courses == want_courses
              and (want_courses == 0 or sees_test_course)
              and own_profile_only)
        failures += 0 if ok else 1
        print(f"{email:26} {role:14} {n_courses:<13} {n_profiles:<14} {'PASS' if ok else 'FAIL'}")

    print()
    if failures:
        print(f"{failures} user(s) failed. Expected roles and course counts are in EXPECTED "
              "at the top of this script.")
        sys.exit(1)
    print("All checks passed: roles are readable from the token, and each user sees "
          "only their own courses and profile.")


if __name__ == "__main__":
    main()
