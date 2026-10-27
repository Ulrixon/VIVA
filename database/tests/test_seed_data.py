"""Tests for the seed data files and their validation (task 5.2).

No database or network is needed:

    python3 -m unittest discover -s database/tests -p "test_*.py"
"""

from __future__ import annotations

import copy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

DATABASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DATABASE_DIR))

import seed_dev_data as seed  # noqa: E402

VALID_CRITERION = {
    "position": 1,
    "name": "Conceptual Accuracy",
    "max_points": 4,
    "levels": [
        {"label": "Proficient", "points": 4},
        {"label": "Beginning", "points": 0},
    ],
}


def rubric_with(**criterion_changes) -> list[dict]:
    criterion = {**copy.deepcopy(VALID_CRITERION), **criterion_changes}
    return [{"exam_title": "Sample exam", "criteria": [criterion]}]


def roster_rows(count: int = seed.ROSTER_SIZE) -> list[dict[str, str]]:
    return [
        {"email": f"viva.synth{n:02d}@vt.edu", "full_name": f"Student {n}",
         "sis_user_id": f"SYNTH-{n:04d}"}
        for n in range(1, count + 1)
    ]


class CommittedFilesTest(unittest.TestCase):
    """Acceptance: the committed files meet the task 5.2 criteria."""

    def test_every_rubric_criterion_has_at_least_two_levels(self):
        rubrics = seed.load_rubrics()
        self.assertGreaterEqual(len(rubrics), 3)
        for rubric in rubrics:
            for criterion in rubric["criteria"]:
                with self.subTest(exam=rubric["exam_title"], criterion=criterion["name"]):
                    self.assertGreaterEqual(len(criterion["levels"]), 2)

    def test_roster_has_sixty_unique_synthetic_students(self):
        rows = seed.load_roster()
        self.assertEqual(len(rows), 60)
        self.assertEqual(len({r["email"] for r in rows}), 60)
        self.assertEqual(len({r["sis_user_id"] for r in rows}), 60)
        for row in rows:
            self.assertTrue(row["email"].startswith("viva.synth"))
            self.assertTrue(row["sis_user_id"].startswith("SYNTH-"))

    def test_roster_file_matches_generator(self):
        result = subprocess.run(
            [sys.executable, str(DATABASE_DIR / "generate_roster.py"), "--check"],
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)


class RubricValidationTest(unittest.TestCase):

    def assertRejected(self, rubrics, expected_fragment):
        problems = seed.validate_rubrics(rubrics)
        self.assertTrue(any(expected_fragment in p for p in problems),
                        f"expected '{expected_fragment}' in {problems}")

    def test_accepts_valid_rubric(self):
        self.assertEqual(seed.validate_rubrics(rubric_with()), [])

    def test_rejects_single_level(self):
        self.assertRejected(rubric_with(levels=[{"label": "Only", "points": 4}]),
                            "at least 2 score levels")

    def test_rejects_points_above_max(self):
        self.assertRejected(rubric_with(levels=[{"label": "A", "points": 5},
                                                {"label": "B", "points": 0}]),
                            "exceed max_points")

    def test_rejects_top_level_below_max(self):
        self.assertRejected(rubric_with(levels=[{"label": "A", "points": 3},
                                                {"label": "B", "points": 0}]),
                            "highest level must be worth max_points")

    def test_rejects_negative_and_overly_precise_points(self):
        self.assertRejected(rubric_with(levels=[{"label": "A", "points": 4},
                                                {"label": "B", "points": -1}]),
                            "points must be 0 or more")
        self.assertRejected(rubric_with(max_points=4.125), "max_points must be above 0")

    def test_rejects_duplicate_labels(self):
        self.assertRejected(rubric_with(levels=[{"label": "A", "points": 4},
                                                {"label": "A", "points": 0}]),
                            "is repeated")

    def test_rejects_position_gap(self):
        self.assertRejected(rubric_with(position=2), "position must be 1")

    def test_rejects_duplicate_exam_titles(self):
        self.assertRejected(rubric_with() + rubric_with(), "used by another rubric")

    def test_rejects_empty_list(self):
        self.assertRejected([], "non-empty list")


class RosterValidationTest(unittest.TestCase):

    def test_accepts_valid_roster(self):
        self.assertEqual(seed.validate_roster(roster_rows(), seed.ROSTER_HEADERS), [])

    def test_rejects_wrong_size(self):
        problems = seed.validate_roster(roster_rows(59), seed.ROSTER_HEADERS)
        self.assertIn("exactly 60 students, found 59", problems[0])

    def test_rejects_wrong_headers(self):
        problems = seed.validate_roster(roster_rows(), ["email", "name"])
        self.assertIn("headers must be exactly", problems[0])

    def test_rejects_duplicates_and_bad_emails(self):
        rows = roster_rows()
        rows[1]["email"] = rows[0]["email"]
        rows[2]["sis_user_id"] = rows[0]["sis_user_id"]
        rows[3]["email"] = "someone@gmail.com"
        problems = "\n".join(seed.validate_roster(rows, seed.ROSTER_HEADERS))
        self.assertIn("is repeated", problems)
        self.assertIn("sis_user_id SYNTH-0001 is repeated", problems)
        self.assertIn("lowercase vt.edu address", problems)

    def test_rejects_existing_test_account(self):
        rows = roster_rows()
        rows[0]["email"] = "viva.student1@vt.edu"
        problems = seed.validate_roster(rows, seed.ROSTER_HEADERS,
                                        {"viva.student1@vt.edu"})
        self.assertIn("already a test account", problems[0])

    def test_load_roster_raises_with_every_problem(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "roster.csv"
            path.write_text("email,full_name,sis_user_id\n"
                            "BAD@vt.edu,,X\n", encoding="utf-8")
            with self.assertRaises(seed.SeedDataError) as ctx:
                seed.load_roster(path)
        self.assertGreaterEqual(len(ctx.exception.problems), 3)


class FakeSupabase:
    """Records requests; the account viva.instructor@vt.edu already exists."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def request(self, method, path, body=None, prefer=None):
        self.calls.append((method, path))
        if method == "POST" and path == "/auth/v1/admin/users":
            return 422, {"msg": "A user with this email address has already been registered"}
        if method == "GET" and path.startswith("/auth/v1/admin/users"):
            return 200, {"users": [{"id": "existing-id", "email": "viva.instructor@vt.edu"}]}
        return 200, None


class EnsureUserTest(unittest.TestCase):

    def test_existing_test_account_is_not_changed(self):
        sb = FakeSupabase()
        user_id = seed.ensure_user(sb, "viva.instructor@vt.edu", "Test Instructor",
                                   "instructor", "pw", update_existing=False, quiet=True)
        self.assertEqual(user_id, "existing-id")
        writes = [c for c in sb.calls if c[0] in ("PUT", "PATCH")]
        self.assertEqual(writes, [], "an existing test account must not be modified")

    def test_existing_account_is_updated_by_default(self):
        # Synthetic students use the default, so a rerun refreshes them.
        sb = FakeSupabase()
        seed.ensure_user(sb, "viva.instructor@vt.edu", "Test Instructor",
                         "instructor", "pw", quiet=True)
        methods = [c[0] for c in sb.calls]
        self.assertIn("PUT", methods)
        self.assertIn("PATCH", methods)


if __name__ == "__main__":
    unittest.main()
