# GET /GraderAgreement (task 20.3)

How consistently graders scored an exam, for each pair of graders who scored the same criteria of the same submissions. An instructor reads it before approving grades (task 12.4). Design: `docs/superpowers/specs/2026-11-20-grader-agreement-design.md`.

## Request

`GET /GraderAgreement?exam_id=<positive bigint>` with a bearer token.

## Access

Instructor accounts only, and the SQL function (`viva_grader_agreement`, schema section 30) also requires an `instructor` enrollment in the exam's course. Grades need not be approved.

Open decision: who may read grader agreement? Options: course instructors only, also TAs, or as `docs/Roles and Permissions.pdf` defines analytics. Interim: instructors enrolled in the course, like `GET /ExportGrades`.

## Which scores count

Two graders' `criterion_scores` rows on the same submission and criterion of this exam, on active submissions of students whose assignment is active. A submission scored by three graders (after an instructor takes over) counts under each of its three pairs. Second graders and main graders count alike.

Both graders of a pair must have finished, that is scored every criterion of the exam (`viva_grader_finished`, task 20.4). A submission where only one of them has finished is left out of that pair's statistics until the other finishes.

## Response 200

`Cache-Control: no-store`. Numbers are decimal strings, rounded to 4 places.

Example: two graders scored submission 21 on both criteria (Content 8 and 6, Delivery 4.5 and 4.5) and submission 22 on Content only (10 and 10). These are the values `test_statistics_per_grader_pair` checks.

```json
{
  "exam_id": "9007199254740993",
  "weighting": "quadratic",
  "criteria": [
    {"id": "7", "name": "Content", "max_points": "10"},
    {"id": "8", "name": "Delivery", "max_points": "5"}
  ],
  "graders": [
    {"id": "00000000-0000-4000-8000-000000000003", "full_name": "Tara Synthetic", "email": "tara@vt.edu"},
    {"id": "00000000-0000-4000-8000-000000000009", "full_name": null, "email": "sam@vt.edu"}
  ],
  "pairs": [{
    "graders": ["00000000-0000-4000-8000-000000000003", "00000000-0000-4000-8000-000000000009"],
    "overall": {"items": 3, "submissions": 2, "mean_gap": "0.6667", "max_gap": "2",
                "exact_agreement": "0.6667", "weighted_kappa": "0.6667", "mean_total_gap": "2"},
    "criteria": [
      {"criterion_id": "7", "items": 2, "submissions": 2, "mean_gap": "1", "max_gap": "2",
       "exact_agreement": "0.5", "weighted_kappa": "0.6667"},
      {"criterion_id": "8", "items": 1, "submissions": 1, "mean_gap": "0", "max_gap": "0",
       "exact_agreement": "1", "weighted_kappa": null}
    ]
  }]
}
```

Only submission 21 has both criteria, so `mean_total_gap` is its total gap (12.5 against 10.5). Since task 20.4 the database would leave submission 22 out, because neither grader scored Delivery; the example keeps it to show a criterion with one item, which `test_statistics_per_grader_pair` checks on mocked pairs. Delivery has one item, so its kappa is `null` and it is left out of the overall kappa.

- `items`: score pairs compared; `submissions`: distinct submissions among them.
- `mean_gap`, `max_gap`: absolute point difference.
- `exact_agreement`: share of items with equal points.
- `mean_total_gap`: mean absolute difference of the two graders' totals, over submissions where both scored every criterion of the exam; `null` when there are none.
- `weighted_kappa`: Cohen's kappa with weight `((a - b) / max_points)^2`. Observed disagreement is the sum of weights over the items; expected is the item count times the mean weight over every combination of the two graders' scores on that criterion. `overall` sums both over criteria with at least 2 items before computing `1 - observed / expected`. `null` with fewer than 2 items or no expected disagreement. It can be negative.
- `pairs` is empty when no submission has two graders.

## Errors

| Status | Detail | Code |
|---|---|---|
| 401 | Account is inactive or unavailable | |
| 403 | Grader agreement is not permitted | |
| 404 | Exam not found | `exam_not_found` |
| 422 | A positive exam ID is required (or request validation) | |
| 503 | Grader agreement service unavailable / Unexpected grader agreement response | |
