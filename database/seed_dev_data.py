#!/usr/bin/env python3
"""Seed the VIVA database with test users, a test course, and sample exams.

Creates one test account per role through the Supabase Auth Admin API, so
passwords, email confirmation, and the role claim in app_metadata are set
exactly as they would be for real users. Then it enrolls the instructor,
TA, and students in a test course. The TA account has the student account
role and the TA course role, because TA exists only as a course role.

It also enrolls the 60 synthetic students in seed_data/roster.csv and
creates one unpublished sample exam for each rubric in
seed_data/rubrics.json. Both files are validated first; if either breaks
a rule, the script stops before changing anything.

Safe to run repeatedly. The six test accounts are created only if they
are missing; existing ones keep their password, metadata, and profile.
Synthetic students, the course, enrollments, exams, and rubrics are
updated instead of duplicated. Rubric criteria and levels that were
removed from the file are removed from the database.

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

import csv
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal, InvalidOperation
from pathlib import Path

LOCAL_DEV_PASSWORD = "VivaDev!2026"

SEED_DATA_DIR = Path(__file__).resolve().parent / "seed_data"
RUBRICS_FILE = SEED_DATA_DIR / "rubrics.json"
ROSTER_FILE = SEED_DATA_DIR / "roster.csv"
ROSTER_SIZE = 60
ROSTER_HEADERS = ["email", "full_name", "sis_user_id"]

# rubric_criteria.max_points and rubric_levels.points are NUMERIC(5,2).
MAX_NUMERIC_5_2 = Decimal("999.99")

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


class SeedDataError(ValueError):
    """Seed data files break a rule. Lists every problem found."""

    def __init__(self, problems: list[str]) -> None:
        super().__init__("\n".join(f"  - {p}" for p in problems))
        self.problems = problems


# ---------------------------------------------------------------------
# Seed data files
# Validated before any network call, so a bad file changes nothing.
# ---------------------------------------------------------------------

def _to_points(value: object) -> Decimal | None:
    """Return value as a NUMERIC(5,2)-compatible Decimal, or None."""
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal, str)):
        return None
    try:
        points = Decimal(str(value))
    except InvalidOperation:
        return None
    if not points.is_finite() or points != points.quantize(Decimal("0.01")):
        return None
    return points


def _text(value: object, max_length: int) -> bool:
    return isinstance(value, str) and 0 < len(value.strip()) <= max_length


def validate_rubrics(rubrics: object) -> list[str]:
    """Return every rule the rubric data breaks; empty means valid.

    Each rubric becomes one sample exam. Each criterion needs at least two
    score levels, points between 0 and max_points, and one level worth
    exactly max_points.
    """
    if not isinstance(rubrics, list) or not rubrics:
        return ["Rubrics must be a non-empty list."]

    problems: list[str] = []
    titles: set[str] = set()
    for r_index, rubric in enumerate(rubrics, start=1):
        if not isinstance(rubric, dict):
            problems.append(f"Rubric {r_index} must be an object.")
            continue
        title = rubric.get("exam_title")
        where = f"Rubric {r_index}"
        if not _text(title, 255):
            problems.append(f"{where}: exam_title is required (255 characters or fewer).")
        else:
            where = f"'{title}'"
            if title in titles:
                problems.append(f"{where}: exam_title is used by another rubric.")
            titles.add(title)

        criteria = rubric.get("criteria")
        if not isinstance(criteria, list) or not criteria:
            problems.append(f"{where}: needs at least one criterion.")
            continue

        for c_index, criterion in enumerate(criteria, start=1):
            if not isinstance(criterion, dict):
                problems.append(f"{where} criterion {c_index} must be an object.")
                continue
            c_where = f"{where} criterion {c_index}"
            if criterion.get("position") != c_index:
                problems.append(f"{c_where}: position must be {c_index} "
                                "(numbered 1, 2, 3 ... in order).")
            if not _text(criterion.get("name"), 255):
                problems.append(f"{c_where}: name is required (255 characters or fewer).")
            max_points = _to_points(criterion.get("max_points"))
            if max_points is None or not 0 < max_points <= MAX_NUMERIC_5_2:
                problems.append(f"{c_where}: max_points must be above 0 and at most "
                                f"{MAX_NUMERIC_5_2}, with at most 2 decimal places.")
                max_points = None

            levels = criterion.get("levels")
            if not isinstance(levels, list) or len(levels) < 2:
                problems.append(f"{c_where}: needs at least 2 score levels.")
                continue

            labels: set[str] = set()
            level_points: list[Decimal] = []
            for l_index, level in enumerate(levels, start=1):
                l_where = f"{c_where} level {l_index}"
                if not isinstance(level, dict):
                    problems.append(f"{l_where} must be an object.")
                    continue
                label = level.get("label")
                if not _text(label, 80):
                    problems.append(f"{l_where}: label is required (80 characters or fewer).")
                elif label in labels:
                    problems.append(f"{l_where}: label '{label}' is repeated.")
                else:
                    labels.add(label)
                points = _to_points(level.get("points"))
                if points is None or points < 0:
                    problems.append(f"{l_where}: points must be 0 or more, "
                                    "with at most 2 decimal places.")
                    continue
                if max_points is not None and points > max_points:
                    problems.append(f"{l_where}: points {points} exceed "
                                    f"max_points {max_points}.")
                level_points.append(points)

            if max_points is not None and level_points and max(level_points) != max_points:
                problems.append(f"{c_where}: the highest level must be worth "
                                f"max_points ({max_points}).")
    return problems


def validate_roster(rows: list[dict[str, str]], headers: list[str] | None,
                    reserved_emails: set[str] = frozenset()) -> list[str]:
    """Return every rule the roster breaks; empty means valid."""
    if headers != ROSTER_HEADERS:
        return [f"Roster headers must be exactly {','.join(ROSTER_HEADERS)}."]

    problems: list[str] = []
    if len(rows) != ROSTER_SIZE:
        problems.append(f"Roster must have exactly {ROSTER_SIZE} students, "
                        f"found {len(rows)}.")

    emails: set[str] = set()
    sis_ids: set[str] = set()
    reserved = {e.lower() for e in reserved_emails}
    for line, row in enumerate(rows, start=2):  # line 1 is the header
        email = (row.get("email") or "").strip()
        if (email != email.lower() or not email.endswith("@vt.edu")
                or len(email) > 255 or email.count("@") != 1):
            problems.append(f"Line {line}: email must be a lowercase vt.edu address.")
        elif email in emails:
            problems.append(f"Line {line}: email {email} is repeated.")
        elif email in reserved:
            problems.append(f"Line {line}: email {email} is already a test account.")
        emails.add(email)

        if not _text(row.get("full_name"), 255):
            problems.append(f"Line {line}: full_name is required.")

        sis_id = (row.get("sis_user_id") or "").strip()
        if not _text(sis_id, 64):
            problems.append(f"Line {line}: sis_user_id is required (64 characters or fewer).")
        elif sis_id in sis_ids:
            problems.append(f"Line {line}: sis_user_id {sis_id} is repeated.")
        sis_ids.add(sis_id)
    return problems


def load_rubrics(path: Path = RUBRICS_FILE) -> list[dict]:
    """Read and validate the sample rubrics. Raises SeedDataError."""
    try:
        rubrics = json.loads(path.read_text(encoding="utf-8"), parse_float=Decimal)
    except (OSError, json.JSONDecodeError) as err:
        raise SeedDataError([f"Cannot read {path.name}: {err}"]) from err
    problems = validate_rubrics(rubrics)
    if problems:
        raise SeedDataError(problems)
    return rubrics


def load_roster(path: Path = ROSTER_FILE) -> list[dict[str, str]]:
    """Read and validate the synthetic roster. Raises SeedDataError."""
    try:
        with path.open(encoding="utf-8", newline="") as file:
            reader = csv.DictReader(file)
            rows = list(reader)
            headers = reader.fieldnames
    except (OSError, csv.Error) as err:
        raise SeedDataError([f"Cannot read {path.name}: {err}"]) from err
    reserved = {email for email, *_ in TEST_USERS}
    problems = validate_roster(rows, list(headers) if headers else None, reserved)
    if problems:
        raise SeedDataError(problems)
    return rows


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
        self.headers = {"apikey": key, "Content-Type": "application/json"}
        # New secret keys aren't JWTs and belong only in apikey. Legacy
        # service_role JWTs also go in Authorization, as before.
        if not key.startswith("sb_secret_"):
            self.headers["Authorization"] = f"Bearer {key}"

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
                password: str, sis_user_id: str | None = None,
                quiet: bool = False, update_existing: bool = True) -> str:
    """Create the user, or update the existing one, and return its ID.

    With update_existing=False, an existing account is left exactly as it
    is (password, metadata, and profile) and only its ID is returned.
    """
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
        if not update_existing:
            if not quiet:
                print(f"  kept     {email:28} (existing account not changed)")
            return user_id
        status, data = sb.request("PUT", f"/auth/v1/admin/users/{user_id}", {
            "password": password,
            "user_metadata": {"full_name": full_name},
            "app_metadata": {"role": role},
        })
        if status != 200:
            fail(f"Could not update {email} ({status}): {data}")
        action = "updated"

    # The signup trigger creates every profile as 'student'. Copy the real
    # role into public.users so it matches app_metadata. The name is copied
    # too, because the trigger only sets it when the account is created.
    profile = {"role": role, "full_name": full_name}
    if sis_user_id:
        profile["sis_user_id"] = sis_user_id
    status, data = sb.request(
        "PATCH", f"/rest/v1/users?id=eq.{user_id}",
        profile, prefer="return=minimal",
    )
    if status not in (200, 204):
        fail(f"Could not update the profile for {email} ({status}): {data}")

    if not quiet:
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
                      course_role: str, email: str, quiet: bool = False) -> None:
    status, data = sb.request(
        "POST", "/rest/v1/enrollments?on_conflict=course_id,user_id",
        {"course_id": course_id, "user_id": user_id, "course_role": course_role},
        prefer="resolution=merge-duplicates,return=minimal",
    )
    if status not in (200, 201, 204):
        fail(f"Could not enroll {email} ({status}): {data}")
    if not quiet:
        print(f"  enrolled {email:28} as {course_role}")


def seed_roster(sb: Supabase, course_id: int, roster: list[dict[str, str]],
                password: str) -> None:
    """Create the synthetic students and enroll them in the test course."""
    for count, row in enumerate(roster, start=1):
        user_id = ensure_user(sb, row["email"], row["full_name"], "student",
                              password, sis_user_id=row["sis_user_id"], quiet=True)
        ensure_enrollment(sb, course_id, user_id, "student", row["email"], quiet=True)
        if count % 10 == 0 and count < len(roster):
            print(f"  ...      {count}/{len(roster)} students", flush=True)
    print(f"  enrolled {len(roster)} synthetic students "
          f"({roster[0]['email']} to {roster[-1]['email']})")


def _in_list(values: list[str]) -> str:
    """Format values for a PostgREST in.(...) filter."""
    quoted = ['"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"' for v in values]
    return urllib.parse.quote("(" + ",".join(quoted) + ")", safe="")


def ensure_exam(sb: Supabase, course_id: int, title: str, created_by: str) -> int:
    """Return the sample exam's ID, creating the exam if it is missing.

    exams has no unique key, so look the exam up by course and title
    first; inserting unconditionally would add a copy on every run.
    """
    status, data = sb.request(
        "GET", f"/rest/v1/exams?select=id&course_id=eq.{course_id}"
               f"&title=eq.{urllib.parse.quote(title, safe='')}&order=id",
    )
    if status != 200 or not isinstance(data, list):
        fail(f"Could not look up exam '{title}' ({status}): {data}")
    if data:
        return data[0]["id"]

    status, data = sb.request(
        "POST", "/rest/v1/exams",
        {"course_id": course_id, "title": title, "created_by": created_by,
         "instructions": "Sample exam created by the seed script for testing rubrics."},
        prefer="return=representation",
    )
    if status not in (200, 201) or not isinstance(data, list) or not data:
        fail(f"Could not create exam '{title}' ({status}): {data}")
    return data[0]["id"]


def ensure_rubric(sb: Supabase, exam_id: int, rubric: dict) -> None:
    """Make the exam's criteria and levels match the rubric exactly."""
    title = rubric["exam_title"]
    criteria = rubric["criteria"]

    status, data = sb.request(
        "POST", "/rest/v1/rubric_criteria?on_conflict=exam_id,position",
        [{"exam_id": exam_id, "position": c["position"], "name": c["name"],
          "description": c.get("description"), "max_points": float(c["max_points"])}
         for c in criteria],
        prefer="resolution=merge-duplicates,return=representation",
    )
    if status not in (200, 201) or not isinstance(data, list):
        fail(f"Could not save criteria for '{title}' ({status}): {data}")
    criterion_ids = {row["position"]: row["id"] for row in data}

    # Remove criteria that are no longer in the file. Grades reference
    # criteria with ON DELETE RESTRICT, so this fails rather than delete
    # graded work.
    status, data = sb.request(
        "DELETE", f"/rest/v1/rubric_criteria?exam_id=eq.{exam_id}"
                  f"&position=gt.{len(criteria)}",
        prefer="return=minimal",
    )
    if status not in (200, 204):
        fail(f"Could not remove old criteria for '{title}' ({status}): {data}")

    level_count = 0
    for criterion in criteria:
        criterion_id = criterion_ids[criterion["position"]]
        levels = criterion["levels"]
        status, data = sb.request(
            "POST", "/rest/v1/rubric_levels?on_conflict=criterion_id,label",
            [{"criterion_id": criterion_id, "label": lv["label"],
              "points": float(lv["points"]), "description": lv.get("description")}
             for lv in levels],
            prefer="resolution=merge-duplicates,return=minimal",
        )
        if status not in (200, 201, 204):
            fail(f"Could not save levels for '{criterion['name']}' ({status}): {data}")

        status, data = sb.request(
            "DELETE", f"/rest/v1/rubric_levels?criterion_id=eq.{criterion_id}"
                      f"&label=not.in.{_in_list([lv['label'] for lv in levels])}",
            prefer="return=minimal",
        )
        if status not in (200, 204):
            fail(f"Could not remove old levels for '{criterion['name']}' "
                 f"({status}): {data}")
        level_count += len(levels)

    print(f"  ready    {title} (exam id={exam_id}, "
          f"{len(criteria)} criteria, {level_count} levels)")


def main() -> None:
    # Check the data files before touching the database.
    try:
        rubrics = load_rubrics()
        roster = load_roster()
    except SeedDataError as err:
        fail(f"Seed data files are invalid. Nothing was changed.\n{err}")

    url, key, password, is_local = load_config()
    sb = Supabase(url, key)
    print(f"Seeding {'local' if is_local else 'hosted'} project at {url}")

    # Teammates already use the test accounts, so existing ones are kept
    # as they are; only missing ones are created.
    print("Users:")
    ids = {email: ensure_user(sb, email, name, role, password,
                              update_existing=False)
           for email, name, role, _ in TEST_USERS}

    print("Course:")
    course_id = ensure_course(sb, created_by=ids["viva.instructor@vt.edu"])

    print("Enrollments:")
    for email, _, _, course_role in TEST_USERS:
        if course_role:
            ensure_enrollment(sb, course_id, ids[email], course_role, email)

    print("Synthetic roster:")
    seed_roster(sb, course_id, roster, password)

    print("Sample exams and rubrics:")
    for rubric in rubrics:
        exam_id = ensure_exam(sb, course_id, rubric["exam_title"],
                              created_by=ids["viva.instructor@vt.edu"])
        ensure_rubric(sb, exam_id, rubric)

    print("\nDone. Log in with any seeded email and "
          + ("the local dev password." if is_local and password == LOCAL_DEV_PASSWORD
             else "the SEED_PASSWORD value."))


if __name__ == "__main__":
    main()
