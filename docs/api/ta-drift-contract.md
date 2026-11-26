# TA Drift API Contract: `GET /TaDrift`

Status (2026-11-26): written and implemented by Wei-Ju Li for task 20.6 (branch `feat/task-20-6-ta-drift-alert`). The SQL is schema section 35. Section 35 needs review by the schema owner, Anil Kommineni, before it is applied to the hosted database.

## Purpose

The proposal's TA persona "wants to know when his scores drift from the professor's so he can correct early rather than be told afterward". This endpoint compares each TA's average score on every rubric criterion of an exam with the course instructors' average, and marks a large gap as an alert.

## Request

`GET /TaDrift?exam_id=<positive bigint>` with a bearer token. `Cache-Control: no-store`.

## Access

Any account role reaches the SQL function (`viva_ta_drift_read`), because a TA's account role may be student or instructor. The function checks the course role:

- an `instructor` enrolled in the exam's course sees every TA who scored the exam or is one of its graders (`exam_graders`);
- a `ta` enrolled in the course sees only themselves, with the instructors' averages (and an empty list of scores if they have none yet);
- anyone else gets 403.

## Which scores count

Every saved `criterion_scores` row on active submissions of actively rostered students (as in `GET /GraderAgreement`), whether or not the grader has finished the submission, so that a TA can correct early. Instructor scores are those of graders enrolled as `instructor` in the course (all instructors pooled); TA scores those of graders enrolled as `ta`. Each side averages over the submissions it scored, so the TA and the instructors usually scored different students.

## When is it an alert

Decided in the backend (`backend/src/services/ta_drift.py`), not stored:

- **Threshold:** the TA's average differs from the instructors' by **more than 10%** of the criterion's maximum points (`threshold`; for a 10-point criterion, more than 1 point). Exactly 10% is not an alert. Fixed value for now (user decision, 2026-11-26).
- **Minimum:** both the TA and the instructors have at least **3** scores on the criterion. Otherwise the status is `not_enough_scores`.
- **Clearing:** nothing is saved, so the next read shows the alert gone as soon as scores change and the gap is back within the threshold.

## Response 200

Means and gaps are decimal strings rounded to 4 places; `gap` is the TA's average minus the instructors' (negative when the TA scores lower).

```json
{
  "exam_id": "9007199254740993",
  "viewer_role": "instructor",
  "threshold_ratio": "0.1",
  "min_scores": 3,
  "criteria": [
    {"id": "7", "name": "Content", "max_points": "10", "threshold": "1",
     "instructors": {"scores": 3, "mean": "6.3333"}},
    {"id": "8", "name": "Delivery", "max_points": "5", "threshold": "0.5",
     "instructors": {"scores": 3, "mean": "4"}}
  ],
  "tas": [{
    "id": "00000000-0000-4000-8000-000000000003",
    "full_name": "Tara Synthetic",
    "email": "tara@vt.edu",
    "alerts": 1,
    "criteria": [
      {"criterion_id": "7", "scores": 3, "mean": "8.3333", "gap": "2", "status": "alert"},
      {"criterion_id": "8", "scores": 3, "mean": "4.5", "gap": "0.5", "status": "ok"}
    ]
  }]
}
```

- `viewer_role`: `instructor` or `ta`. With `ta`, `tas` holds exactly the caller.
- `instructors.mean`, `mean`: `null` with no scores. `gap`: `null` unless both sides have scores.
- `status`: `alert`, `ok` or `not_enough_scores`. `alerts` counts the TA's `alert` rows.
- Each TA has one row per criterion, in rubric order. TAs are sorted by name (email when there is no name).

## Errors

| Status | `code` | When |
|---|---|---|
| 401 | | Not signed in, or the account is inactive |
| 403 | | Not an instructor or TA of this exam's course |
| 404 | `exam_not_found` | The exam does not exist |
| 422 | | Bad `exam_id` |
| 503 | | Database unavailable, or its reply failed validation |

## Rollout

Section 35 adds one read-only function, `service_role` only, and no columns, indexes or browser RLS grants. On the hosted database, run section 35 on its own in the SQL Editor; it is `CREATE OR REPLACE` and safe to rerun. Deploy the backend after the SQL.

## Not covered

- A setting for the threshold (fixed at 10% for now).
- Comparing only submissions both graded (double grading, task 20.1/20.2): the averages are over different students, so a TA who happened to grade stronger students can show a gap. The minimum of 3 scores limits noise but does not remove this.
- Notifications: the alert shows on the submissions page when it is opened.
