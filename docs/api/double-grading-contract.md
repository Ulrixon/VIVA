# GET /DoubleGrading (task 20.2)

Every grader's scores, comments and marked intervals for one submission, side by side. Grading stays blind: a grader sees another grader's work only after every grader of the submission has finished. Task 20.5's disagreement view reads this route; task 20.4 tests who may read it.

## Request

`GET /DoubleGrading?submission_id=<positive bigint>` with a bearer token.

## Access

Any account role reaches the SQL function (`viva_double_grading_read`, schema section 31), which allows:

- an instructor of the exam's course;
- a TA of that course who is one of the submission's graders (`submission_graders`, main or second). Being an assigned grader of the exam (`exam_graders`) is not enough.

The submission must be active and its student actively rostered, as for `POST /SubmitScore`. Everyone else gets 403.

## Who is listed

Every `submission_graders` row of the submission: the main grader (the first to save a score, or an instructor who took over) and any second graders (task 20.1). A grader whose claim was taken over is no longer listed; their scores stay in the database but do not count.

## Finished, complete and blind

- `finished`: the grader has saved a score on every rubric criterion of the exam (`viva_grader_finished`). Always false for an exam with no rubric.
- `double_graded`: the submission has a main grader and a second grader.
- `complete`: `double_graded` and every listed grader has finished.
- Blind grading: when the caller is one of the listed graders and the submission is not complete, every *other* grader has `hidden: true` with `scores` and `intervals` null. This applies to an instructor who is a grader too. An instructor who is not a grader always sees everyone.

There is no separate "submit" step: a grader finishes by scoring every criterion through `POST /SubmitScore`.

## Response 200

`Cache-Control: no-store`. Points are decimal strings without trailing zeros. Graders are ordered main first, then second graders by assignment time.

```json
{
  "submission_id": "21",
  "exam_id": "9",
  "double_graded": true,
  "complete": false,
  "criteria": [
    {"id": "7", "name": "Content", "max_points": "10"},
    {"id": "8", "name": "Delivery", "max_points": "5"}
  ],
  "graders": [
    {
      "grader_id": "00000000-0000-4000-8000-000000000003",
      "full_name": "Tara Synthetic",
      "email": "tara@vt.edu",
      "role": "main",
      "is_caller": true,
      "finished": true,
      "hidden": false,
      "scores": [
        {"criterion_id": "7", "points": "8", "decision": "overridden", "comment": "Explains the invariant",
         "ai_suggestion_id": null, "updated_at": "2026-11-21T15:04:05Z"},
        {"criterion_id": "8", "points": "4", "decision": "accepted", "comment": null,
         "ai_suggestion_id": "31", "updated_at": "2026-11-21T15:05:10Z"}
      ],
      "intervals": [{"start_ms": 1000, "end_ms": 2500, "criterion_id": "7", "note": "Explains the invariant"}]
    },
    {
      "grader_id": "00000000-0000-4000-8000-000000000009",
      "full_name": null,
      "email": "sam@vt.edu",
      "role": "second",
      "is_caller": false,
      "finished": false,
      "hidden": true,
      "scores": null,
      "intervals": null
    }
  ]
}
```

`ai_suggestion_id` is the AI suggestion the grader started from; its cited segments come from the suggestion (not returned here yet).

The backend refuses a database reply that does not fit these rules (for example another grader's scores shown to a grader before the submission is complete, a score above its criterion's maximum, or `finished` not matching the scores) with 503 rather than passing it on.

## Errors

| Status | Detail | Code |
|---|---|---|
| 401 | Account is inactive or unavailable | |
| 403 | Double grading is not permitted | |
| 404 | Submission not found | `submission_not_found` |
| 422 | A positive submission ID is required (or request validation) | |
| 503 | Double grading service unavailable / Unexpected double grading response / Double grading service is not configured | |

## Related

- Grader agreement (`GET /GraderAgreement`, task 20.3) counts a submission for a grader pair only when both have finished (task 20.4), using the same `viva_grader_finished`.
- `GET /SubmissionWorkspace` still returns only the caller's own scores (`my_scores`).
