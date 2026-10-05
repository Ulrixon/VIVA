#!/usr/bin/env python3
"""Seed the VIVA database with test users, a test course, and enrollments.

Creates one test account per role through the Supabase Auth Admin API, so
passwords, email confirmation, and the role claim in app_metadata are set
exactly as they would be for real users. Then it enrolls the instructor,
TA, and students in a test course. The TA account has the student account
role and the TA course role, because TA exists only as a course role.

Safe to run repeatedly: existing users, the course, and enrollments are
updated instead of duplicated.

Uses only the Python standard library.

Environment variables
    SUPABASE_URL               API URL (local: http://127.0.0.1:54321)
    SUPABASE_SERVICE_ROLE_KEY  Service role key. Never commit or log it.
    SEED_PASSWORD              Password for every seeded user. Required for
                               a hosted project; defaults to a fixed dev
                               password for a local project.

Normally run by scripts/init_db.sh, which sets these variables.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

LOCAL_DEV_PASSWORD = "VivaDev!2026"

# (email, full name, account role, course role or None if not enrolled)
# TA is a course role only: the TA account is a student account that holds
# the TA role in the test course.
TEST_USERS = [
    ("viva.admin@vt.edu",      "VIVA Admin",      "admin",      None),
    ("viva.instructor@vt.edu", "Test Instructor", "instructor", "instructor"),
    ("viva.ta@vt.edu",         "Test TA",         "student",    "ta"),
    ("viva.student1@vt.edu",   "Test Student 1",  "student",    "student"),
    ("viva.student2@vt.edu",   "Test Student 2",  "student",    "student"),
    # Not enrolled anywhere: used to check that course data stays hidden
    # from students outside the course.
    ("viva.outsider@vt.edu",   "Test Outsider",   "student",    None),
]

TEST_COURSE = {
    "code": "CS 4520",
    "title": "VIVA Test Course",
    "term": "Fall 2026",
    "section": "001",
}


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    sys.exit(1)


def load_config() -> tuple[str, str, str, bool]:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        fail("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.")

    host = urllib.parse.urlparse(url).hostname or ""
    is_local = host in ("127.0.0.1", "localhost")

    password = os.environ.get("SEED_PASSWORD", "")
    if not password:
        if not is_local:
            fail("SEED_PASSWORD is required when seeding a hosted project.")
        password = LOCAL_DEV_PASSWORD
    return url, key, password, is_local


class Supabase:
    """Minimal client for the Auth Admin API and the REST API."""

    def __init__(self, url: str, key: str) -> None:
        self.url = url
        self.headers = {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    def request(self, method: str, path: str, body: dict | None = None,
                prefer: str | None = None) -> tuple[int, object]:
        headers = dict(self.headers)
        if prefer:
            headers["Prefer"] = prefer
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.url + path, data=data,
                                     headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read()
                return resp.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read()
            try:
                payload = json.loads(raw) if raw else None
            except json.JSONDecodeError:
                payload = raw.decode(errors="replace")
            return err.code, payload
        except urllib.error.URLError as err:
            fail(f"Cannot reach {self.url}: {err.reason}")
            raise  # unreachable; keeps type checkers happy


def find_user_id(sb: Supabase, email: str) -> str | None:
    status, data = sb.request("GET", "/auth/v1/admin/users?page=1&per_page=1000")
    if status != 200 or not isinstance(data, dict):
        fail(f"Could not list users ({status}): {data}")
    for user in data.get("users", []):
        if user.get("email", "").lower() == email.lower():
            return user["id"]
    return None


def ensure_user(sb: Supabase, email: str, full_name: str, role: str,
                password: str) -> str:
    """Create the user, or update the existing one, and return its ID."""
    status, data = sb.request("POST", "/auth/v1/admin/users", {
        "email": email,
        "password": password,
        "email_confirm": True,                 # skip the verification email
        "user_metadata": {"full_name": full_name},
        "app_metadata": {"role": role},        # authoritative role claim
    })

    if status in (200, 201) and isinstance(data, dict):
        user_id = data["id"]
        action = "created"
    else:
        user_id = find_user_id(sb, email)
        if user_id is None:
            fail(f"Could not create {email} ({status}): {data}")
        status, data = sb.request("PUT", f"/auth/v1/admin/users/{user_id}", {
            "password": password,
            "app_metadata": {"role": role},
        })
        if status != 200:
            fail(f"Could not update {email} ({status}): {data}")
        action = "updated"

    # The signup trigger creates every profile as 'student'. Copy the real
    # role into public.users so it matches app_metadata.
    status, data = sb.request(
        "PATCH", f"/rest/v1/users?id=eq.{user_id}",
        {"role": role}, prefer="return=minimal",
    )
    if status not in (200, 204):
        fail(f"Could not set role for {email} ({status}): {data}")

    print(f"  {action:8} {email:28} account role={role}")
    return user_id


def ensure_course(sb: Supabase, created_by: str) -> int:
    status, data = sb.request(
        "POST", "/rest/v1/courses?on_conflict=code,term,section",
        {**TEST_COURSE, "created_by": created_by},
        prefer="resolution=merge-duplicates,return=representation",
    )
    if status not in (200, 201) or not isinstance(data, list) or not data:
        fail(f"Could not create test course ({status}): {data}")
    course_id = data[0]["id"]
    print(f"  ready    {TEST_COURSE['code']} {TEST_COURSE['term']} "
          f"section {TEST_COURSE['section']} (id={course_id})")
    return course_id


def ensure_enrollment(sb: Supabase, course_id: int, user_id: str,
                      course_role: str, email: str) -> None:
    status, data = sb.request(
        "POST", "/rest/v1/enrollments?on_conflict=course_id,user_id",
        {"course_id": course_id, "user_id": user_id, "course_role": course_role},
        prefer="resolution=merge-duplicates,return=minimal",
    )
    if status not in (200, 201, 204):
        fail(f"Could not enroll {email} ({status}): {data}")
    print(f"  enrolled {email:28} as {course_role}")


def main() -> None:
    url, key, password, is_local = load_config()
    sb = Supabase(url, key)
    print(f"Seeding {'local' if is_local else 'hosted'} project at {url}")

    print("Users:")
    ids = {email: ensure_user(sb, email, name, role, password)
           for email, name, role, _ in TEST_USERS}

    print("Course:")
    course_id = ensure_course(sb, created_by=ids["viva.instructor@vt.edu"])

    print("Enrollments:")
    for email, _, _, course_role in TEST_USERS:
        if course_role:
            ensure_enrollment(sb, course_id, ids[email], course_role, email)

    print("\nDone. Log in with any seeded email and "
          + ("the local dev password." if is_local and password == LOCAL_DEV_PASSWORD
             else "the SEED_PASSWORD value."))


if __name__ == "__main__":
    main()
