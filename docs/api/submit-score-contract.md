# Score API Contract: `POST /SubmitScore`

Task 12.1. Proposed; not implemented.

## Sources

- `docs/Roles and Permissions.pdf` (PR #7): permission matrix §4.4 (`POST /SubmitScore`: Student No, TA Assigned, Instructor Own course, Admin No); §4 rules (identity and role only from the verified token; 403 for every permission failure; 404 only when the record does not exist); rejection cases 10 and 19; §6.4 (removing a TA keeps their scores).
- `docs/VIVA_Design_doc.pdf`: the Grading Service (`POST /SubmitScore`) saves scores, comments and marked intervals; graders accept, override or annotate each score; every grading action is logged.
- `database/viva_schema.sql` on `main`: `criterion_scores`, `ai_suggestions`, `rubric_criteria`, `submissions`, `submission_graders`, `exam_graders`, `enrollments`, `grade_approvals`, `audit_logs`.

## Conventions

These match the implemented exam APIs (`docs/api/exams-contract.md`): JSON is snake_case; BIGINT IDs are decimal strings; timestamps are ISO 8601 UTC; points are decimal strings with at most 2 decimals (`NUMERIC(5,2)`) and the request also accepts JSON numbers. Errors use the house shape `{"detail": "...", "code": "..."}` (`CodedHTTPException`), where `code` is present only for the contract codes listed below.

## Request

`POST /SubmitScore` with `Authorization: Bearer <Supabase access token>`.

```json
{
  "submission_id": "42",
  "criterion_id": "7",
  "points": "8.50",
  "decision": "overridden",
  "comment": "Explained push/pop but not why LIFO matters.",
  "ai_suggestion_id": "301",
  "time_spent_ms": 41000
}
```

| Field | Required | Rule |
|---|---|---|
| `submission_id` | yes | positive BIGINT string |
| `criterion_id` | yes | positive BIGINT string; must belong to the submission's exam |
| `points` | yes | `0 ≤ points ≤ rubric_criteria.max_points`, at most 2 decimals |
| `decision` | yes | `accepted`, `overridden` or `annotated` |
| `comment` | no | trimmed; blank → `null` |
| `ai_suggestion_id` | no | must be a suggestion for this submission and criterion |
| `time_spent_ms` | no | integer ≥ 0; stored in the audit row |

The grader is the caller (`grader_id` comes from the token). Any `grader_id` sent in the body is ignored.

## Server behavior

Checks run in this order:

1. Valid token and active account, else 401.
2. The body has the right shape and types (table above: required fields, ID format, `decision` value, points as a number with at most 2 decimals, `time_spent_ms` an integer), else 422. FastAPI's request validation runs this before the handler, so a malformed body gets 422 even from a caller who may not score.
3. The submission exists, else 404.
4. The caller may score it, else 403. This is the "Assigned / Own course" rule from §4.4:
   - The caller has course role `instructor` in the submission's course (`enrollments`, read from the database on each request). Case 19: an instructor may score a submission assigned to a TA.
   - Or the caller has course role `ta` in that course and is assigned: a `submission_graders` row for this submission, or an `exam_graders` row for its exam. Case 10: a TA scoring an unassigned submission gets 403.
   - Students and admins without one of these course roles get 403.
5. The exam has no `grade_approvals` row, else 409 `grades_locked`.
6. The values fit this submission: the criterion belongs to its exam, `points ≤ max_points`, and `ai_suggestion_id` is for this submission and criterion, else 422.
7. In one transaction: upsert `criterion_scores` on `(submission_id, criterion_id, grader_id)`, set `updated_at = now()`, and insert an `audit_logs` row with `action = score.<decision>`, `target_type = criterion_score`, the submission and criterion IDs, `old_value`/`new_value` (points, decision, comment) and `time_spent_ms`.

Each grader has their own row, so a second grader never overwrites the first (`criterion_scores` comment).

## `200` response

```json
{
  "score_id": "900",
  "submission_id": "42",
  "criterion_id": "7",
  "grader_id": "11111111-1111-4111-8111-111111111111",
  "points": "8.50",
  "decision": "overridden",
  "comment": "Explained push/pop but not why LIFO matters.",
  "ai_suggestion_id": "301",
  "created_at": "2026-11-05T15:02:11Z",
  "updated_at": "2026-11-05T15:09:40Z"
}
```

If the same request is sent again, it stores the same values, adds another audit row and returns `200`.

## Errors

| Status | `code` | When |
|---|---|---|
| 401 | — | missing, invalid or expired token; inactive account |
| 403 | — | caller may not score this submission (step 4) |
| 404 | — | submission does not exist |
| 409 | `grades_locked` | the exam's grades are approved |
| 422 | — | malformed body (step 2); criterion not in this exam, points over the maximum, suggestion for another submission or criterion (step 6) |
| 503 | — | database unavailable |

## Negative authorization tests

- A student calls it, even for their own submission: 403.
- A TA scores a submission they are not assigned to, by submission or exam: 403 (case 10).
- A TA of another course: 403.
- An instructor of another course: 403.
- An admin with no course role: 403.
- A grader from the body is ignored: the score row's `grader_id` is the caller.
- After approval, even for the instructor: 409.
- A removed TA (no longer `ta` in `enrollments`): 403, and their earlier scores stay (§6.4).

## Open decisions

- Open decision: must `accepted` reference a `supported` suggestion with `points` equal to `suggested_points`? Options: enforce (422) / allow free use. Interim: allow any points, and record the decision as sent.
- Open decision: must `annotated` include a comment? Options: require (422) / optional. Interim: optional.
- Open decision: are marked intervals (`grader_intervals`, design: "Saves scores, comments, and marked intervals") saved here or by a separate endpoint? Interim: not part of this request.

## Dependencies

- Dependency: a server-only RPC that does steps 3–7 in one transaction, like the exam RPCs (schema §14–16). Owner: schema owner (Anil).
- Dependency: `GET /ClassSubmissions` and `GET /IndividualSubmission` (proposed) to show graders what they may score; not in this contract.
