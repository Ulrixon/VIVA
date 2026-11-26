# Grade Export API Contract: `GET /ExportGrades`

Status (2026-11-06): written and implemented by Anil Kommineni for task 15.2 (branch `submissions-api`). Decisions 1 to 4 below are confirmed by Anil Kommineni (2026-11-06). Rahil Desai's `POST /SubmitScore` contract (task 12.1) should keep decision 2's grader rule.

## Sources

- `database/viva_schema.sql`: `grade_approvals` ("Once an exam is approved ... the Canvas CSV can be exported"), `submissions.status` and `final_comment`, `criterion_scores`, `submission_graders.is_second_grader`, `users.sis_user_id`. The function is `viva_grade_export` (section 20).
- `docs/api/canvas-gradebook-csv.md` (task 15.1): the Canvas layout and why comments are a separate file.
- `docs/Roles and Permissions.pdf`: exporting grades is an instructor action.

## Request

```http
GET /ExportGrades?exam_id=9007199254740993&format=canvas
Authorization: Bearer <instructor session token>
```

- `exam_id`: positive BIGINT as a decimal string.
- `format`: `canvas` (default) or `comments`.

Only accounts with role `instructor` pass the guard. The database function also requires an `instructor` enrollment in the exam's course; TAs cannot export.

## Response

`200` with `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="viva-exam-<exam_id>-<format>.csv"` and `Cache-Control: no-store`.

`format=canvas` (no byte order mark), ready for Canvas **Grades → Import**:

```csv
Student,ID,SIS User ID,SIS Login ID,Section,Oral exam 1
Points Possible,,,,,17.5
Aaron Synthetic,,900000001,aaron,,14.5
beth@vt.edu,,,beth,,17.5
```

`format=comments` (UTF-8 with a byte order mark, for Excel):

```csv
Student,Email,SIS User ID,SIS Login ID,Score,Points Possible,Comment
Aaron Synthetic,aaron@vt.edu,900000001,aaron,14.5,17.5,"Clear answers, cite the lecture next time."
beth@vt.edu,beth@vt.edu,,beth,17.5,17.5,
```

Rows are sorted by email. An approved exam with no approved submissions returns the header rows only. Column details are in `docs/api/canvas-gradebook-csv.md`.

Each successful call writes an audit row `grades.exported` (target the exam, `new_value: {"student_count": n}`).

## Errors

| Status | `code` | When |
|---|---|---|
| 401 | | Not signed in, or the account is inactive |
| 403 | | Not an instructor account, or not an instructor of this exam's course |
| 404 | `exam_not_found` | The exam does not exist |
| 409 | `grades_not_approved` | The exam has no `grade_approvals` row |
| 409 | `grades_incomplete` | An approved submission has no main grader, or its main grader has not scored every rubric criterion, or the exam has no rubric |
| 422 | | Bad `exam_id` or `format` |
| 503 | | Database unavailable, or its reply failed validation |

A 409 exports nothing; there is no partial file.

## Decisions (confirmed by Anil Kommineni, 2026-11-06)

1. **Approved means both the exam and the submission.** The exam must have a `grade_approvals` row (the schema says approval enables export), and only active submissions with status `approved` by actively rostered students are exported. Reason: the task says "approved grades only", and the demo checks that unapproved grades in the same exam are left out.
2. **Final score is the main grader's total.** It is the sum of `criterion_scores.points` on the exam's criteria from the submission's main grader: its one `submission_graders` row with `is_second_grader = false`. `POST /SubmitScore` records that row when the first main score is saved and refuses main scores from anyone else unless an instructor takes over (option A, 2026-11-06; `docs/api/submit-score-contract.md` step 7). Second graders (task 20.1) and earlier graders before a take-over are never exported. Reason: `criterion_scores` keeps one row per grader per criterion, so without one recorded main grader the export cannot tell which score is final.
3. **Incomplete grades stop the whole export.** Reason: a partial total in Canvas looks like a real grade and is easy to miss.
4. **The comment is `submissions.final_comment`,** in the separate comments file. Reason: the schema defines it as the overall comment exported with the final score, and Canvas cannot import comments. Per-criterion comments are not exported.

## Not covered

- The instructor page calls this from the **Final grades** panel after approval (task 15.3, `frontend/src/lib/gradeExport.ts`). The CORS setup does not expose `Content-Disposition` to the browser, so the frontend names the file the same way (`viva-exam-<exam_id>-<format>.csv`) and keeps the bytes as sent, including the comments file's byte order mark.
- Approval (task 12.4, `POST /ApproveGrades`, schema section 28, `docs/api/grade-approval-contract.md`) writes `grade_approvals` and sets status `approved`. Until section 28 is on the hosted database, tests use seeded data.
