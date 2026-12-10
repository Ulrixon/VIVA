# Exam statistics (task 17.1)

The [FastAPI route](../../backend/src/controllers/exam_statistics.py) serves `GET /ExamStatistics?exam_id=<id>` for the [instructor dashboard](../frontend/class-dashboard.md). It authenticates the account, calls the section 34 SQL function and validates the reply before returning it with `Cache-Control: no-store`.

Sources:
- `database/viva_schema.sql` section 34: `viva_exam_statistics(p_actor_id uuid, p_exam_id bigint)`.
- `database/tests/exam_statistics.integration.test.mjs`: the rules below, with synthetic data.

## Calling it

Server-only, like the other `viva_*` functions: `service_role` may execute it, browsers may not. The endpoint passes the caller's ID from the verified token as `p_actor_id`. It is read-only and writes no audit row.

| SQLSTATE | Message | HTTP status |
|---|---|---|
| `PT401` | Account is inactive or missing | 401 |
| `PT422` | A positive exam ID is required | 422 |
| `PT404` | Exam not found | 404 |
| `PT403` | Exam statistics are not permitted | 403 (TAs, and instructors of other courses) |

The API admits instructor and admin account roles. The database also requires an instructor enrollment in the exam’s course. A course TA alone cannot read these statistics.

## Which grades count

The same rules as the grade export, without needing approval:
- **Current submissions:** the active submission of each actively rostered student.
- **Graded:** a current submission whose main grader (`submission_graders.is_second_grader = FALSE`) has scored every criterion of the rubric. Only the main grader's scores count. Second graders, and graders who scored before an instructor took over, are left out. An exam with no rubric has no graded submissions.

## Reply

```json
{
  "exam_id": "17",
  "course_id": "3",
  "title": "Oral exam 1",
  "points_possible": "15",
  "summary": {
    "rostered": 5, "submitted": 4, "graded": 2, "approved": false,
    "mean": "13.5", "median": "13.5", "min": "12", "max": "15", "std_dev": "1.5"
  },
  "distribution": [
    { "from_percent": 0, "to_percent": 10, "students": 0 },
    "… ten bands in all …",
    { "from_percent": 90, "to_percent": 100, "students": 1 }
  ],
  "criteria": [
    { "id": "41", "position": 1, "name": "Content", "max_points": "10",
      "graded": 2, "mean": "9", "mean_percent": "90", "min": "8", "max": "10" }
  ],
  "review_time": { "submissions": 2, "total_ms": 110000, "mean_ms": 55000, "median_ms": 55000 },
  "ai_assist": {
    "scores": 4, "with_suggestion_available": 3, "started_from_suggestion": 2,
    "accepted": 1, "overridden": 1, "annotated": 0, "mean_abs_difference": "0.5"
  },
  "students": [
    { "student_id": "uuid", "full_name": "Aaron Synthetic", "email": "aaron@vt.edu",
      "submission_id": "73", "status": "ready_for_grading", "graded": true, "score": "12" }
  ]
}
```

- **IDs, points, means and percents are strings.** They are decimals with no trailing zeros, like the export. Means, medians and standard deviations are rounded to 2 places, percents to 1. Counts and milliseconds are JSON numbers.
- **`summary`:** `rostered` counts actively rostered students, and `submitted` counts their current submissions. The statistics cover graded totals; `std_dev` is the population standard deviation. `approved` is true once final grades are approved.
- **`distribution`:** graded totals in ten bands of percent of `points_possible`. A total of exactly 100% goes in the 90–100 band.
- **`criteria`:** every rubric criterion in rubric order, computed over graded submissions.
- **`review_time`:** for each graded submission, the main grader's `time_spent_ms` on score saves (`score.*` audit rows) is summed. `submissions` counts the graded submissions that have any time recorded. Saves without a time are left out.
- **`ai_assist`:** covers the main grader's scores on graded submissions:
  - `with_suggestion_available`: how many scores had a supported AI suggestion for that criterion;
  - `started_from_suggestion`: how many saved a suggestion ID;
  - `accepted`, `overridden` and `annotated`: the decisions on those scores;
  - `mean_abs_difference`: the mean gap between suggested and final points.
- **`students`:** every actively rostered student, sorted by email.
  - `submission_id` is `null` when the student hasn't submitted.
  - `score` is `null` until the submission is graded.
  - The page opens a graded submission by its `submission_id` (task 17.3).

**Nothing graded is not an error.** Counts are 0, statistics are `null`, `distribution` is `[]`, and each criterion has `graded: 0` with `null` statistics.

## Performance

The tests load a 60-student class, with 4 criteria, AI suggestions and review time on every score. One call takes about 12 ms in PGlite, well under the one-second target. Section 34 adds `idx_audit_submission` (`audit_logs (submission_id)`) so review time doesn't scan the whole audit log.

## Rollout

For an environment missing the RPC, review section 34 of the canonical schema against the target database and follow the [database rollout guide](../../database/README.md). The API release and the SQL installation are separate steps.
