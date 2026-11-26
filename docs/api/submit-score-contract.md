# Score API Contract: `POST /SubmitScore`

Task 12.1. Proposed by Rahil Desai. Marked intervals added by task 12.2 (2026-11-20). Addition by Anil Kommineni (2026-11-06, marked "Main grader" below): one main grader per submission, so the grade export (`docs/api/grade-export-contract.md`) has one score per criterion. The database function `viva_score_submit` (schema section 21) implements steps 3–7 and the addition; the `POST /SubmitScore` route (`backend/src/controllers/scores.py`, 2026-11-07) validates the body and calls it. Section 21 was not on the hosted project as of 2026-11-06; until it is applied there, the hosted route returns 503.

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
| `take_over` | no | Main grader: `true` lets an instructor become the main grader of a submission another grader holds. Default `false`. |
| `intervals` | no | Task 12.2: the caller's whole set of marked intervals for the submission, at most 100 items of `{ "start_ms": int, "end_ms": int, "criterion_id": string \| null, "note": string \| null }`. `0 ≤ start_ms < end_ms ≤ 2147483647`; `criterion_id` null means the whole submission and otherwise must be in this exam's rubric; `note` at most 500 characters, trimmed, blank → `null`. Omitted or `null` keeps the saved intervals; a list, even empty, replaces them. |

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
   - Main grader: the submission must be active and its student actively rostered (as for reading, `docs/api/submissions-contract.md` decision 2), else 403. `take_over: true` from anyone but a course instructor is 403.
5. The exam has no `grade_approvals` row, else 409 `grades_locked`.
6. The values fit this submission: the criterion belongs to its exam, `points ≤ max_points`, and `ai_suggestion_id` is for this submission and criterion, else 422.
7. Main grader, in the same transaction as step 8. A caller with a `submission_graders` row marked `is_second_grader` is a second grader: they save their own scores and skip this step. For everyone else:
   - The submission has no main grader (no `submission_graders` row with `is_second_grader = false`): the caller becomes it, and an audit row `grading.claimed` is written.
   - The caller is the main grader: continue.
   - Another grader is: 409 `graded_by_another_grader`, unless `take_over` is `true` (an instructor, see step 4). Then the claim moves to the caller and an audit row `grading.taken_over` records the earlier grader. The earlier grader's scores stay but stop counting, so the new main grader must score every criterion before the export accepts the submission.
   - A TA assigned with a `submission_graders` row (not second) is already the main grader before they score.
   The submission row is locked first, so two graders cannot both become main grader.
8. In one transaction: upsert `criterion_scores` on `(submission_id, criterion_id, grader_id)`, set `updated_at = now()`, and insert an `audit_logs` row with `action = score.<decision>`, `target_type = criterion_score`, the submission and criterion IDs, `old_value`/`new_value` (points, decision, comment) and `time_spent_ms`. When `intervals` is a list, delete the caller's `grader_intervals` rows for the submission and insert the new set. A second grader's intervals stay separate. The intervals are saved before the audit row, and when `intervals` is a list that row also holds the caller's set before and after as `old_value.intervals` and `new_value.intervals` (task 12.5, Anil Kommineni, 2026-11-21; each item `{start_ms, end_ms, criterion_id, note}` in time order). Without `intervals` the row has no `intervals` key, and `old_value` is null only for a first score that sent no intervals.

Each grader has their own row, so a second grader never overwrites the first (`criterion_scores` comment). Only the main grader's rows count toward the exported score.

## `200` response

```json
{
  "score_id": "900",
  "submission_id": "42",
  "criterion_id": "7",
  "grader_id": "11111111-1111-4111-8111-111111111111",
  "is_main_grader": true,
  "points": "8.50",
  "decision": "overridden",
  "comment": "Explained push/pop but not why LIFO matters.",
  "ai_suggestion_id": "301",
  "created_at": "2026-11-05T15:02:11Z",
  "updated_at": "2026-11-05T15:09:40Z"
}
```

If the same request is sent again, it stores the same values (the same set of intervals, not a second copy), adds another audit row and returns `200`.

## Errors

| Status | `code` | When |
|---|---|---|
| 401 | — | missing, invalid or expired token; inactive account |
| 403 | — | caller may not score this submission (step 4) |
| 404 | — | submission does not exist |
| 409 | `grades_locked` | the exam's grades are approved |
| 409 | `graded_by_another_grader` | Main grader: another grader holds the submission (step 7) |
| 422 | — | malformed body (step 2); criterion not in this exam, points over the maximum, suggestion for another submission or criterion (step 6); an interval criterion not in this exam (`Intervals are invalid for this submission`) |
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
- Main grader: a second TA, or a co-instructor without `take_over`, scores a submission another grader holds: 409.
- Main grader: a TA sends `take_over: true`: 403.

## Open decisions

- Open decision: must `accepted` reference a `supported` suggestion with `points` equal to `suggested_points`? Options: enforce (422) / allow free use. Interim: allow any points, and record the decision as sent.
- Open decision: must `annotated` include a comment? Options: require (422) / optional. Interim: optional.
- Open decision: are marked intervals (`grader_intervals`, design: "Saves scores, comments, and marked intervals") saved here or by a separate endpoint? Decided 2026-11-11 (Wei-Ju, task 11.8): saved here, by task 12.2, not by a separate endpoint. Until then the grading workspace keeps each grader's marks in the browser (see `docs/frontend/grading-workspace.md`).
  - Request field: `intervals` (table above), saved by `viva_score_submit` in the same transaction as the score (task 12.2, 2026-11-20). The grading workspace adds it to every score save (`withIntervals` in `frontend/src/lib/graderIntervals.ts`) and keeps the browser draft, because saved intervals are not read back yet. Until they are, a browser with no draft leaves `intervals` out, so it never clears marks saved from another browser; a draft the grader emptied in this browser is kept and sends `[]`, which clears them. The backend sends `p_intervals` only when `intervals` is given, so saves without intervals also work on a database where section 21 predates task 12.2.
  - Still open: reading saved intervals back (for example in `GET /SubmissionWorkspace`), so marks appear on another device after the score is saved.

## Dependencies

- Dependency: a server-only RPC that does steps 3–8 in one transaction, like the exam RPCs (schema §14–16). Owner: schema owner (Anil). Done locally 2026-11-06: `viva_score_submit(p_actor_id, p_submission_id, p_criterion_id, p_points, p_decision, p_comment, p_ai_suggestion_id, p_time_spent_ms, p_take_over)` in schema section 21; not yet on the hosted project. Its errors: PT401, PT404 `Submission not found`, PT403 `Scoring is not permitted`, PT409 `Grades for this exam are approved` / `Submission is graded by another grader`, PT422 with fixed messages.
- Dependency: `GET /ClassSubmissions` and `GET /IndividualSubmission` (proposed) to show graders what they may score; not in this contract.
