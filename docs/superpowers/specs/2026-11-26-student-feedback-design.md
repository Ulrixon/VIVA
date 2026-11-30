# Student feedback API (task 16.1): design

Date: 2026-11-26. Task 16.1, Sprint 5 (owner Rahil Desai).

## Intent

A student opens their exam feedback after the instructor approves the exam's
grades and sees, per rubric criterion, the main grader's score (the same
score the Canvas export totals) and comment, with a jump to the moment in their video that supports it. Nobody
else's feedback, and nothing before approval, may ever reach them.

Consumer: task 16.2 (Cheng-Shun Chuang, PR #95). Its proposed wire shape is in
`docs/api/student-feedback-consumer.md` on `sprint5/16-2-student-feedback`.
This design keeps that shape and adds one field.

## Confirmed requirements

- `docs/Roles and Permissions.pdf` §4.4: `GET /Feedback`, "Read approved
  scores and comments": Student = Own, after approval; TA, instructor and
  admin = No (403).
- §3: identity from the verified token only; 403 for every permission
  failure, including another student's record; 404 only when the record does
  not exist; 401 for a missing, expired or inactive account.
- `docs/api/submissions-contract.md`: `GET /IndividualSubmission` never
  returns scores; approved feedback is `GET /Feedback`. Signed view links
  last 15 minutes by contract (`VIEW_LINK_SECONDS`, default 900), are
  created only on request and are never logged.
- Decision 2 (2026-11-04, Anil Kommineni): work by a student removed from the
  roster is hidden from everyone, the student included (403).
- `grade_approvals`: approval is per exam and "students can see their
  feedback" once it exists. Approval sets the exam's listed submissions to
  status `approved`.
- Sprint 5 sheet, task 16.2: the feedback page shows per-criterion scores
  and comments, so `criterion_scores.comment` is student-visible after
  approval. (Canvas gets only the total and `final_comment`; per-criterion
  comments are not exported, `docs/api/grade-export-contract.md`.)
- Section 20 (export): the final score is the main grader's
  (`submission_graders.is_second_grader = false`) `criterion_scores`.
  Feedback uses the same rule so the student sees the grade Canvas gets.

## Goals, non-goals, anti-goals

- Goal: one read, `GET /Feedback?submission_id=<id>`, for the owning student.
- Non-goals: a total-score field the UI does not use; second-grader or AI
  scores; transcript text; feedback for staff (they have the workspace);
  writes or audit rows (a student reading their own grade is not audited,
  like `GET /IndividualSubmission`).
- Anti-goals: any score, comment, interval or video link reaching a student
  before approval, or reaching anyone but the owner.

## Approaches

1. **New SQL function + thin route (chosen).** `viva_student_feedback(actor,
   submission)` in `database/viva_schema.sql` does every permission check
   and builds the reply in one statement; the Python layer validates the
   reply and signs the video link, as `/IndividualSubmission` does. Matches
   every other read in the codebase (`SECURITY INVOKER`, service-role only,
   PT error codes).
2. Reuse `viva_submission_read` plus new score queries from Python.
   Rejected: permission logic would split between SQL and Python, and the
   approval check and score read would not be one consistent snapshot.
3. Extend `GET /IndividualSubmission` with scores after approval.
   Rejected: its contract says it never carries scores, and the permission
   spec names a separate endpoint.

## Design

### SQL: `public.viva_student_feedback(p_actor_id uuid, p_submission_id bigint) RETURNS jsonb`

Checks, stopping at the first failure (same order as section 18):

1. Caller exists and is active, else PT401.
2. `p_submission_id` positive, else PT422.
3. Submission exists, else PT404.
4. Caller is the submission's `student_id`, has `course_role = 'student'`
   in the exam's course, and has an `active` `exam_assignments` row for the
   exam; else PT403. Staff are refused here even in their own course.

Then:

- **Not approved** (no `grade_approvals` row for the exam, or the submission
  is not active or not `approved`; the export counts only active
  submissions):
  return `{student_id, exam_id, submission_id, approved: false}` only.
- **Approved:** return the fields below. `storage.video_key` is included for
  the Python layer to sign and is stripped before the reply.

```json
{
  "student_id": "uuid", "exam_id": "501", "submission_id": "21",
  "approved": true,
  "final_comment": "text or null",
  "criteria": [
    {"criterion_id": "11", "name": "Reasoning", "score": "3.5", "max_points": "4",
     "comment": "text or null", "evidence_start_ms": 61000}
  ],
  "storage": {"video_key": "submissions/..."}
}
```

- `criteria`: every rubric criterion of the exam, in rubric order
  (`rubric_criteria.position`, unique per exam). `score` and `comment` come from the
  main grader's `criterion_scores` row. Decimals are text with no trailing
  zeros (`trim_scale(...)::text`), as in the export.
- If an approved submission lacks a main grader or a score on any criterion,
  raise PT409 "Approved grades are incomplete" (same rule as the export)
  rather than show a partial grade.
- `evidence_start_ms`: the earliest `start_ms` among the main grader's
  `grader_intervals` for that criterion; `null` when there are none.
- `REVOKE` from `PUBLIC, anon, authenticated`; `GRANT` to `service_role`.
- Schema header changelog line and a section comment, like other sections.

### Backend

- `GET /Feedback?submission_id=` in a new `controllers/feedback.py`, using
  the existing `current_user` dependency (any signed-in account; the SQL
  decides), the `ID_PATTERN` / BIGINT check used by `/IndividualSubmission`,
  and `Cache-Control: no-store`.
- Repository calls the RPC with its own code table, like
  `repositories/grade_export.py`: PT401→401, PT403→403, PT404→404,
  PT422→422, PT409 "Approved grades are incomplete"→409
  `grades_incomplete`; anything else→503.
- Service validates the reply with a strict Pydantic model (503 on mismatch
  or a `submission_id` that is not the requested one), signs
  `storage.video_key` with the existing `ViewLinkSigner` ("video") only when
  approved, and returns `video: {url, expires_at, mime_type}`. No signer
  configured: 503 `view_links_unavailable`, as today. `mime_type` is
  `video/mp4` for `.mp4` keys and `video/webm` for `.webm` keys.
- Never logs the link or the key.

### Tests

- SQL integration (`database/tests/*.integration.test.mjs`, existing
  harness): owner after approval gets main-grader scores, not second-grader
  ones; another student 403; course TA and instructor 403; removed from
  roster 403; not approved returns only the four fields; inactive earlier
  attempt returns `approved:false`; missing submission 404; incomplete
  approved grades 409; `evidence_start_ms` is the earliest interval.
- Backend pytest: route requires a token (401); 403/404 pass through;
  approved reply is signed and `storage` is stripped; pending reply has no
  `video`/`criteria`; malformed RPC reply is 503; `no-store` header.

## Decisions and open items

- Ruling: pending feedback returns 200 `{approved:false}` with no grade data,
  not 403. It matches the 16.2 consumer and reveals only the status the
  student already sees in `GET /Exams`.
- Ruling: `final_comment` is added to the consumer's proposed shape; the UI
  can ignore it. Nothing writes it yet, so it is `null` until 19.3
  (Cheng-Shun Chuang, PR #98) saves accepted summaries there.
- Open decision: may an admin read feedback? The spec says No; interim:
  No (403), the narrowest rule.
- Dependency: the new SQL function — schema owner Anil Kommineni reviews it
  in the PR.
- Dependency: the backend deploy does not run SQL (`database/README.md`).
  The new section must be applied to hosted Supabase through an authorized
  SQL editor before `/Feedback` works live; until then it returns 503 —
  a maintainer with hosted database access. Hosted acceptance is not claimed
  from local tests.
- Dependency: 16.2 must confirm field names and `evidence_start_ms` in
  milliseconds against this reply — Cheng-Shun Chuang.

## Left to the builder

File and class names, Pydantic model layout, test fixture names, and the
exact header comment wording.
