# Grade Approval API Contract: `GET /GradeApproval`, `POST /ApproveGrades`

Status (2026-11-20): written and implemented by Wei-Ju Li for task 12.4 (branch `feat/task-12-4-grade-approval`). The SQL is schema section 28. **The rules below are proposed and need review by the schema owner, Anil Kommineni**, before section 28 is applied to the hosted database.

## Sources

- `database/viva_schema.sql`: `grade_approvals` ("Once an exam is approved, its grades are locked, students can see their feedback, and the Canvas CSV can be exported. Each exam is approved at most once"), `submissions.status`, `criterion_scores`, `submission_graders`, `audit_logs`.
- `docs/api/grade-export-contract.md` (task 15.2): an export needs the `grade_approvals` row and submissions with status `approved`, and counts only the main grader's scores. This contract writes exactly that.
- `docs/api/submit-score-contract.md` (task 12.1): the main-grader rule and the `grades_locked` refusal after approval.
- `docs/Roles and Permissions.pdf`: approving final grades is an instructor action.

## `GET /GradeApproval?exam_id=<id>`

The exam's grade state, for the approval panel on the instructor submissions page.

```http
GET /GradeApproval?exam_id=9007199254740993
Authorization: Bearer <instructor session token>
```

`200`, `Cache-Control: no-store`:

```json
{
  "exam_id": "9007199254740993",
  "title": "Oral exam 1",
  "criteria_count": 2,
  "points_possible": "17.5",
  "rostered": 3,
  "approval": null,
  "submissions": [
    {
      "submission_id": "21",
      "student_id": "00000000-0000-4000-8000-000000000011",
      "full_name": "Aaron Synthetic",
      "email": "aaron@vt.edu",
      "status": "ready_for_grading",
      "scored": 2,
      "score": "14.5",
      "complete": true
    }
  ]
}
```

- `submissions`: every active submission by an actively rostered student, sorted by name (email when there is no name). Earlier attempts and removed students are left out, as in the export.
- `scored`: how many of the exam's criteria the submission's main grader has scored. `score`: the main grader's total as decimal text with no trailing zeros, or `null` when there is no main grader yet. Second graders' scores never count.
- `complete`: the exam has a rubric, there is a main grader, and they scored every criterion.
- `rostered`: actively rostered students, with or without a submission.
- `approval`: `null`, or `{"approved_at": "2026-11-20T15:04:05Z", "approved_by": {"full_name": "...", "email": "..."}}`. `approved_by` is `null` if that account was deleted.

## `POST /ApproveGrades`

```http
POST /ApproveGrades
Authorization: Bearer <instructor session token>
Content-Type: application/json

{"exam_id": "9007199254740993"}
```

`200` with the same body as `GET /GradeApproval`, now with `approval` set and every listed submission at status `approved`.

In one transaction, approval:

1. inserts the exam's `grade_approvals` row (`approved_by` = the caller);
2. sets every listed submission to status `approved`;
3. writes one audit row `grades.approved` (target the exam, `new_value: {"submission_count": n, "scores": {"<submission_id>": "<total>"}}`).

## Errors

| Status | `code` | When |
|---|---|---|
| 401 | | Not signed in, or the account is inactive |
| 403 | | Not an instructor account, or not an instructor of this exam's course (TAs cannot approve) |
| 404 | `exam_not_found` | The exam does not exist |
| 409 | `already_approved` | The exam is already approved (`POST` only) |
| 409 | `grades_incomplete` | A listed submission is not `complete`, including work still uploading or transcribing, or the exam has no rubric (`POST` only) |
| 409 | `nothing_to_approve` | No listed submissions (`POST` only) |
| 415 | | `POST` body is not JSON |
| 422 | | Bad `exam_id` |
| 503 | | Database unavailable, or its reply failed validation |

A 409 changes nothing.

## Proposed decisions (need Anil's review)

1. **All or nothing.** Approval needs every listed submission complete. Reason: approval locks the exam for good (no score changes, no new submissions), so a submission left unscored could never be graded.
2. **Students without a submission do not block approval.** They get no grade and, after approval, can no longer submit (sections 19, 25 and 27 refuse with `grades_locked`). The confirmation in the UI says so.
3. **Once per exam, no undo.** The schema allows one `grade_approvals` row per exam. Reopening grades is not part of this task.
4. **Status `graded` is not required.** Nothing sets `graded` today, so approval checks the scores, not the status.
5. **Race with score saves.** Approval locks the exam row, then the exam's active submissions. `viva_score_submit` locks the submission before checking `grade_approvals`, so a save either finishes before approval reads the scores or is refused with `grades_locked`.

## Rollout

Section 28 adds four functions and no columns, indexes or browser RLS grants. On the hosted database, run section 28 on its own in the SQL Editor; it is `CREATE OR REPLACE` and safe to rerun. Deploy the backend after the SQL, as with the other sections.

## Not covered

- Second graders (task 20.1) do not affect approval; double-grading rules (task 20.2) may add a check later.
- `submissions.final_comment` is not written here; the export's comments file stays empty until something writes it.
- The export button is task 15.3.
