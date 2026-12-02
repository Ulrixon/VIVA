# GET /ExamStatistics (task 17.2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An instructor-only `GET /ExamStatistics?exam_id=` that returns the `viva_exam_statistics` reply unchanged once its shape checks out.

**Architecture:** Copy the `/GraderAgreement` and `/TaDrift` layering: controller (auth guard, query check, `no-store`) → service (strict pydantic check, `exam_id` match, return the raw reply) → repository (PostgREST RPC, `CODES` table).

**Tech Stack:** FastAPI, pydantic v2, httpx, pytest (`cd backend && uv run pytest -q`).

**Spec:** `docs/superpowers/specs/2026-11-26-exam-statistics-api-design.md`; reply contract `docs/api/exam-statistics-contract.md`; SQL `database/viva_schema.sql` section 34.

## Global Constraints

- Route `GET /ExamStatistics`, query `exam_id` matching `ID_PATTERN`, then `controllers.submissions.bigint(exam_id, "Exam ID")`.
- Guard `require_account_role("instructor")`. Response `Cache-Control: no-store`.
- `CODES`: PT401→401 "Account is inactive or missing" (`WWW-Authenticate: Bearer`); PT403→403 "Exam statistics are not permitted"; PT404→404 "Exam not found", code `exam_not_found`; PT422→422 "A positive exam ID is required". Anything else → 503 "Exam statistics service unavailable"; a bad reply → 503 "Unexpected exam statistics response"; missing env → 503 "Exam statistics service is not configured".
- No SQL or frontend changes. Synthetic fixtures only. No Claude co-author on commits.

## Review Focus

1. Type coercion: a count arriving as `"5"` or `true` must be a 503, not passed through. Use pydantic `strict=True` on the reply models (test in Task 1).
2. Extra data in a student row (for example `"password"`) must be a 503 (Task 1).
3. A student with `full_name: null` and no submission (`submission_id`/`status`/`score` null) must pass (Task 1, in the fixture).
4. Nothing graded (zeros, null statistics, `distribution: []`, criteria with `graded: 0`) is a 200 (Task 1).
5. A TA whose account role is `instructor` gets past the guard and must get 403 from PT403 (covered by the PT403 mapping case).

---

### Task 1: The route, end to end

**Files:**
- Create: `backend/src/schemas/exam_statistics.py`, `backend/src/repositories/exam_statistics.py`, `backend/src/services/exam_statistics.py`, `backend/src/controllers/exam_statistics.py`
- Modify: `backend/src/app.py` (import and `include_router` after `ta_drift_router`), `backend/tests/test_route_guards.py` (import `repositories.exam_statistics`; add `("GET", "/ExamStatistics"): {"instructor"}` and the path `"/ExamStatistics?exam_id=7"`; add the module to `REPOSITORIES`)
- Test: `backend/tests/test_exam_statistics.py`

**Interfaces:**
- Produces: `ExamStatisticsReply(Strict)` with `model_config = ConfigDict(extra="forbid", strict=True)` and nested models for summary, band, criterion, review_time, ai_assist and student, using the field names and nullability from the contract. Decimals use `DECIMAL_PATTERN`; IDs use `ID_PATTERN`; `student_id` uses `UUID_PATTERN`; status is `SubmissionStatus | None` from `schemas.submissions`; `title` and `full_name` are at most 255 characters; `email` at most 320; at most 100 criteria and 2,000 students; counts are `int` with `ge=0`.
- `ExamStatisticsRepository(request).read(actor_id: str, exam_id: str) -> Any`, plus `exam_statistics_repository(request)`, `CODES`.
- `ExamStatisticsService(repository).read(user: CurrentUser, exam_id: str) -> Any`: validates and returns the original object unchanged; 503 if validation fails or `reply["exam_id"] != exam_id`. Plus `exam_statistics_service`.

- [ ] **Step 1: Write the failing tests** in `test_exam_statistics.py`, with the same fixtures (`client`, `install_database`, `replying`) as `test_grader_agreement.py`. `REPLY` is the contract example made consistent: 2 students, one graded with `full_name` set, one with `full_name: None` and no submission, with ten bands.
  - `test_statistics_pass_through`: 200; `response.json() == REPLY`; `cache-control == "no-store"`; the URL ends in `/rest/v1/rpc/viva_exam_statistics`; `apikey` is sent; the payload is `{"p_actor_id": USER, "p_exam_id": EXAM}`.
  - `test_nothing_graded_is_not_an_error`: a reply with zero counts, null statistics, `distribution: []` and criteria with `graded: 0` → 200, unchanged.
  - `test_bad_requests_never_reach_the_database` with `["", "exam_id=0", "exam_id=abc", "exam_id=9223372036854775808"]` → 422, no calls.
  - `test_database_errors`: the four PT codes, plus PT409 and a `22P02` carrying `sb_secret_synthetic` → 503. Expected bodies are as in Global Constraints; `www-authenticate` only on 401.
  - `test_unexpected_replies_are_503`: `exam_id` mismatch; an extra top-level key; an extra student key `password`; `summary.rostered` as `"2"`; `summary.graded` as `True`; `points_possible` `"15.0"`; a bad `student_id`; status `"pending"`; a list instead of an object; a band missing `students`. Each → 503 with no student email in the body.
  - `test_unreachable_database_is_503`.
  - `test_passed_on_messages_match_the_schema`: the section between `-- 34. SERVER-ONLY EXAM STATISTICS` and `-- 35. SERVER-ONLY TA DRIFT READ`, for PT401, PT403, PT404 and PT422.
- [ ] **Step 2: Run and see it fail.** `cd backend && uv run pytest tests/test_exam_statistics.py -q` should give 404s and an import error for `repositories.exam_statistics`.
- [ ] **Step 3: Implement** the four modules (copied from `grader_agreement`), register the router and update `test_route_guards.py`.
- [ ] **Step 4: Run** `uv run pytest tests/test_exam_statistics.py tests/test_route_guards.py -q` and expect all to pass.
- [ ] **Step 5: Commit** `feat(backend): GET /ExamStatistics for the class dashboard (17.2)`.

### Task 2: Task note and full suite

**Files:**
- Create: `memory-bank/tasks/task-17-2-dashboard-api.md` (facts, the open decisions on route name and admin access, the section 34 hosted dependency, and verification with real counts)

- [ ] **Step 1:** Run `cd backend && uv run pytest -q` and expect everything to pass; record the count. (No SQL changed, so `database` tests aren't needed.)
- [ ] **Step 2:** Write the note, then commit `docs(memory): task 17.2 note`.
