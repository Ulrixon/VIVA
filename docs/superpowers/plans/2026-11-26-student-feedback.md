# Student Feedback API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `GET /Feedback?submission_id=` returns the owning student's approved per-criterion scores and comments with a signed video link, and nothing to anyone else.

**Architecture:** A new server-only SQL function (schema section 36) does every permission check and builds the reply; a thin FastAPI route/repository/service validates it and signs the video key, mirroring `/ExportGrades` (repository code table) and `/IndividualSubmission` (signing).

**Tech Stack:** PostgreSQL (PGlite tests, `node:test`), FastAPI on Cloudflare Workers Python, Pydantic, httpx, pytest.

**Spec:** `docs/superpowers/specs/2026-11-26-student-feedback-design.md`

## Global Constraints

- Identity comes only from the verified token (`p_actor_id = user.id`); never from the query.
- 403 for every permission failure; 404 only when the submission does not exist; 401 for missing or inactive accounts.
- Student only: course TAs, instructors and admins get 403.
- Pending reply is exactly `{student_id, exam_id, submission_id, approved: false}`: no `criteria`, `final_comment` or `video`.
- Scores are the main grader's (`submission_graders.is_second_grader = false`); decimals as `trim_scale(x)::text`.
- PT409 "Approved grades are incomplete" → HTTP 409 code `grades_incomplete`.
- Never log, return or store the R2 key; the reply has `Cache-Control: no-store`.
- SQL is `SECURITY INVOKER`, `SET search_path = ''`, qualified names, `REVOKE ... FROM PUBLIC, anon, authenticated`, `GRANT ... TO service_role`, ends with `NOTIFY pgrst, 'reload schema';`.
- All test identities and data are synthetic.

## Review Focus

- A student whose own attempt is an earlier inactive one in an approved exam: expects `approved:false`, not old scores. (Task 1 test `inactive attempt is pending`.)
- A second grader's scores and intervals on the same submission: must never appear. (Task 1 test `uses only the main grader`.)
- A student removed from the roster after approval: expects 403. (Task 1 test `removed student is refused`.)
- A criterion the main grader scored with intervals on other criteria only: `evidence_start_ms` is `null`, not another criterion's time. (Task 1 test `evidence per criterion`.)
- No signer configured in the environment while approved: 503 `view_links_unavailable`, never a reply without `video`. (Task 2 test `approved without signer is 503`.)

---

### Task 1: SQL function `viva_student_feedback` (section 36)

**Files:**
- Modify: `database/viva_schema.sql` (header changelog line after the 2026-11-26 TA drift entry; new section 36 at the end of the file)
- Create: `database/tests/student_feedback.integration.test.mjs` (copy the PGlite setup, `uid`, `expectSqlState`, `addSubmission` helpers from `grader_agreement.integration.test.mjs`)

**Interfaces:**
- Produces: `public.viva_student_feedback(p_actor_id uuid, p_submission_id bigint) RETURNS jsonb`.
  Pending: `{"student_id","exam_id","submission_id","approved":false}`.
  Approved: those plus `"approved":true, "final_comment": text|null, "criteria":[{"criterion_id","name","score","max_points","comment","evidence_start_ms": int|null}], "storage":{"video_key": text}`. IDs are text.
  Errors: PT401 'Account is inactive or missing', PT422 'A positive submission ID is required', PT404 'Submission not found', PT403 'Feedback access is not permitted', PT409 'Approved grades are incomplete'.

- [ ] **Step 1: Write the failing tests.** Fixture: one course, one exam with criteria at positions 1 and 2 (max 4 and 6), students A and B rostered `active`, a TA (`ta`, in `exam_graders` and main `submission_graders`), a second grader, an instructor. A's active submission scored by both graders; main grader intervals on criterion 1 at 61000 and 5000 ms. Approve by inserting `grade_approvals` and setting status `approved`. Tests:
  - `owner sees main-grader feedback after approval`: `approved === true`, criteria in position order, scores `'3.5'`/`'6'`, comments match, `storage.video_key` matches, `final_comment` null.
  - `uses only the main grader`: second grader scores `'1'` never appear.
  - `evidence per criterion`: criterion 1 `evidence_start_ms === 5000`, criterion 2 `null`.
  - `pending before approval`: before approving, result deep-equals the four-field object.
  - `inactive attempt is pending`: A's older inactive submission in the approved exam returns `approved:false`.
  - `another student is refused`: B calling on A's submission → `PT403`.
  - `staff are refused`: TA and instructor → `PT403`.
  - `removed student is refused`: set A's assignment status to `removed` → `PT403`.
  - `inactive account / bad id / missing`: inactive user → `PT401`; id `0` → `PT422`; unknown id → `PT404`.
  - `incomplete approved grades`: delete one main score → `PT409` 'Approved grades are incomplete'.
  - `only service_role may execute`: `has_function_privilege('authenticated', 'public.viva_student_feedback(uuid,bigint)', 'EXECUTE')` is false.

- [ ] **Step 2: Run to see them fail.** From `database/`: `node --test tests/student_feedback.integration.test.mjs`. Expected: fails with function `viva_student_feedback` does not exist.

- [ ] **Step 3: Implement section 36** in `viva_schema.sql`. Check order as section 18 (PT401, PT422, PT404, PT403). Ownership: `s.student_id = p_actor_id`, an `enrollments` row with `course_role = 'student'` in the exam's course, and `exam_assignments` (exam, student) with `status = 'active'`. Approved iff a `grade_approvals` row exists for the exam AND `s.status = 'approved'`. Per criterion: `LEFT JOIN` the main grader's `criterion_scores`; `evidence_start_ms = min(gi.start_ms)` over the main grader's `grader_intervals` with that `criterion_id`. Raise PT409 if no main grader or any criterion lacks a score. Order criteria by `position`.

- [ ] **Step 4: Run the tests to see them pass.** Same command, then `npm test` in `database/` for the whole suite. Expected: all pass.

- [ ] **Step 5: Commit** `feat(db): viva_student_feedback for GET /Feedback (task 16.1)`.

### Task 2: Backend route `GET /Feedback`

**Files:**
- Create: `backend/src/schemas/feedback.py`, `backend/src/repositories/feedback.py`, `backend/src/services/feedback.py`, `backend/src/controllers/feedback.py`
- Modify: `backend/src/app.py` (include router), `backend/tests/test_route_guards.py` (`("GET", "/Feedback"): ANY` and request `("/Feedback?submission_id=21", {})`)
- Test: `backend/tests/test_feedback.py` (fixtures in the style of `test_grader_agreement.py`: `install_database`, `replying`, `CurrentUser(USER, None, "student")`)

**Interfaces:**
- Consumes: Task 1's RPC and reply shape; `ViewLinkSigner.sign("video", key) -> ViewLink(url, expires_at)` and `view_link_signer` from `storage/view_links.py`; `bigint` from `controllers/submissions.py`; `ID_PATTERN` from `schemas/submissions.py`.
- Produces: `FeedbackRepository.read(actor_id: str, submission_id: str) -> Any` (RPC `viva_student_feedback`, code table PT401/403/404/422 + PT409 'Approved grades are incomplete' → `grades_incomplete`, else 503 "Feedback service unavailable"); `FeedbackService.read(user, submission_id) -> PendingFeedback | ApprovedFeedback`; Pydantic models `FeedbackCriterion`, `PendingFeedback`, `ApprovedFeedback` (with `video: FeedbackVideo{url, expires_at, mime_type}`), all `extra="forbid"`.

- [ ] **Step 1: Write the failing tests** in `test_feedback.py`:
  - `test_pending_reply_has_no_grades`: RPC pending → 200, body equals the four fields, header `cache-control: no-store`, RPC JSON is `{"p_actor_id": USER, "p_submission_id": "21"}`.
  - `test_approved_reply_is_signed`: with a fake signer returning `ViewLink("https://r2.example/signed", "2026-12-01T12:15:00Z")` → body has `criteria`, `final_comment`, `video.url`, `video.mime_type == "video/webm"` for a `.webm` key (`video/mp4` for `.mp4`), and no `storage` key anywhere in the body text.
  - `test_approved_without_signer_is_503`: signer `None` → 503 code `view_links_unavailable`.
  - `test_errors_pass_through`: PT403→403, PT404→404, PT401→401 with `WWW-Authenticate`, PT409 incomplete → 409 code `grades_incomplete`, unknown code → 503.
  - `test_malformed_reply_is_503`: wrong `submission_id`, extra key, or `approved:true` without `storage` → 503.
  - `test_invalid_id_is_422`: `submission_id=0` and `abc` → 422 without calling the RPC.

- [ ] **Step 2: Run to see them fail.** From `backend/`: `uv run pytest tests/test_feedback.py tests/test_route_guards.py -q`. Expected: 404 route not found / import errors.

- [ ] **Step 3: Implement** the four modules and include the router in `app.py`. Controller: `@router.get("/Feedback", response_model=None)`, `User = Annotated[CurrentUser, Depends(current_user)]`, sets `Cache-Control: no-store`. Service signs only when approved, after validation; `mime_type` from the key suffix (`.webm` → `video/webm`, else `video/mp4`); `ValueError` from signing → 503 `view_links_unavailable`.

- [ ] **Step 4: Run to see them pass,** then the full backend suite: `uv run pytest -q`. Expected: all pass.

- [ ] **Step 5: Commit** `feat(backend): GET /Feedback for approved student feedback (task 16.1)`.

### Task 3: Contract doc

**Files:**
- Create: `docs/api/feedback-contract.md` (request, both reply shapes, errors table, who may call, link lifetime, the open admin decision and the hosted-SQL dependency; field names match Task 2's models exactly).

- [ ] **Step 1: Write the doc** and check every field and status against `test_feedback.py`.
- [ ] **Step 2: Commit** `docs(api): GET /Feedback contract (task 16.1)`.

Memory-bank updates (`active-context.md`, `progress.md`, a task file) are proposed to Rahil after Task 3 and applied only on approval.
