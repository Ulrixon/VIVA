# POST /UploadUrl Implementation Plan (task 9.3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `POST /UploadUrl`: check that the student may upload to the exam, then return a presigned R2 `PUT` URL. Saving the pending upload waits on contract item C1.

**Architecture:** Same layers as `GET /Exams` (task 8.3): controller → service → repository. A new read-only SQL function, `viva_upload_eligibility`, returns the section 5 step 3 facts in one RPC. The service maps those facts to contract error codes, builds the object key, and presigns with `storage/presign.py` (task 9.1). `create_pending_upload` raises `503 storage_unavailable` until C1 decides where pending uploads are stored, so the endpoint never issues a URL it can't track.

**Tech Stack:** FastAPI on Cloudflare Python Workers (Pyodide), httpx to PostgREST RPC, PostgreSQL plpgsql, PGlite for the database tests, pytest.

**Spec:** `docs/api/upload-contract.md` sections 4, 5, 6 and 9. This branch is based on `feat/r2-upload-setup` (PR #35), because the presigner isn't on `main` yet.

## Global Constraints

- Method and path: `POST /UploadUrl`. JSON is camelCase: `examId`, `kind`, `contentType`, `sizeBytes`.
- `kind` is `video` or `report`. Types: `video/webm` or `video/mp4` for video; `application/pdf` for report. Match the whole string exactly; no parameters.
- Limits: video 524288000 bytes, report 26214400 bytes, `sizeBytes` ≥ 1. URL lifetime 1800 s.
- Object key: `uploads/{examId}/{studentUserId}/{uploadId}.{ext}`, where `uploadId` is a UUID4 string. Video goes to the recordings bucket, report to the reports bucket.
- Sign `Content-Type` and `Content-Length` (= `sizeBytes`). `requiredHeaders` holds only `Content-Type`.
- Response header `Cache-Control: no-store`. Never log `uploadUrl`.
- Errors use `CodedHTTPException` (`{"detail", "code", ...extra}`). Field errors use `details: {"field": ...}`; 413 uses `details: {"maxSizeBytes": ...}`.
- Check order: auth steps 1–2 (`require_account_role("student")`), then body parse (400), then step 3 in contract order (404 `exam_not_found` → 403 `not_course_student` → `not_rostered` → `exam_not_published` → `exam_closed`), then 400 `unsupported_content_type`, 413 `file_too_large`, then 409 `resubmission_not_allowed` (video only, `allow_multiple_attempts` false, and any existing submission row).
- The caller ID comes only from the token. A `userId` or `studentId` in the body is ignored.
- Secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` are Worker secrets. Bucket names are plain vars.
- Commits list only Rahil as author (no co-author lines). Applying SQL to hosted Supabase needs explicit approval; this plan doesn't do it.

## Review Focus

1. `examId` sent as `"42"`, `true` or `0` → 400 `invalid_request` with `details.field == "examId"` (strict positive int). Test in Task 3.
2. `contentType` `video/webm;codecs=vp8` (the client was supposed to strip it) → 400 `unsupported_content_type`, not a URL. Test in Task 3.
3. `sizeBytes` exactly at the limit is allowed; limit + 1 → 413 with `details.maxSizeBytes`. Test in Task 3.
4. `due_at` equal to the current time counts as closed, and a rostered TA gets `not_course_student`. Tests in Task 1.
5. R2 secrets missing, once pending state exists → 503 `storage_unavailable` with no URL in the body. Test in Task 3.

---

### Task 1: SQL eligibility function

**Files:**
- Modify: `database/viva_schema.sql`: add a change-log line (2026-10-25) to the header, then add section `17. SERVER-ONLY UPLOAD ELIGIBILITY` at the end, before the final `NOTIFY`
- Create: `database/tests/upload_eligibility.integration.test.mjs`

**Interfaces:**
- Produces: `public.viva_upload_eligibility(p_actor_id uuid, p_exam_id bigint) RETURNS jsonb`, with keys `exam_found`, `course_student`, `rostered`, `published`, `closed`, `has_submission` and `allow_multiple_attempts` (all booleans). When the exam doesn't exist, it returns `{"exam_found": false}` only. It raises `PT401` for an inactive or missing account, the same way `viva_student_exams_list` does. It's `SECURITY INVOKER`, `SET search_path = ''`, and only `service_role` may execute it.

- [ ] **Step 1: Write the failing tests.** Copy the PGlite setup from `roster.integration.test.mjs`: load `viva_schema.sql` and seed synthetic users, a course, and enrollments. Cases:
  - Rostered student, published exam, `due_at` +1 day, no submission → all true except `closed` and `has_submission` false.
  - Missing exam → `{exam_found: false}`.
  - TA with an active `exam_assignments` row → `course_student: false`.
  - Roster row `removed` → `rostered: false`.
  - Unpublished → `published: false`.
  - `due_at = now()` → `closed: true`. `due_at` NULL → `closed: false`.
  - An inactive (non-active) submission row exists → `has_submission: true`.
  - Inactive account → error code `PT401`.
  - `anon` and `authenticated` lack EXECUTE.
- [ ] **Step 2: Run `cd database && npm test` and confirm the new file fails** (function does not exist).
- [ ] **Step 3: Implement the function.** Closed means `e.due_at IS NOT NULL AND e.due_at <= now()`. `course_student` means an `enrollments` row with `course_role = 'student'` exists for `(e.course_id, p_actor_id)`. `rostered` means `exam_assignments.status = 'active'`. `has_submission` means any `submissions` row for `(exam, student)`, active or not.
- [ ] **Step 4: Run `cd database && npm test`. Expected: all tests pass, roster tests included.**
- [ ] **Step 5: Commit** `feat(db): upload eligibility check for POST /UploadUrl (task 9.3)`.

### Task 2: Repository

**Files:**
- Create: `backend/src/repositories/uploads.py`
- Test: `backend/tests/test_upload_url.py` (repository part)

**Interfaces:**
- Consumes: the Task 1 RPC.
- Produces: `class UploadsRepository(request: Request)`, which reads `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from `request.scope["env"]` (503 if missing, same as `StudentExamsRepository`). It also reads `R2_ACCOUNT_ID`, `R2_RECORDINGS_BUCKET`, `R2_REPORTS_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` into attributes, `None` when absent.
  - `async eligibility(actor_id: str, exam_id: int) -> dict`
  - `async create_pending_upload(*, upload_id: str, actor_id: str, exam_id: int, kind: str, content_type: str, size_bytes: int, bucket: str, key: str, expires_at: datetime) -> None`
  - `def uploads_repository(request: Request) -> UploadsRepository`

- [ ] **Step 1: Write failing tests** with httpx `MockTransport`, like `test_student_exams.install_transport`:
  - The RPC is posted to `/rest/v1/rpc/viva_upload_eligibility` with `apikey` and body `{"p_actor_id": ..., "p_exam_id": 42}`.
  - A 200 JSON object is returned as-is.
  - `PT401`/401 → `HTTPException` 401.
  - Any other status, invalid JSON, or a transport error → 503 `"Upload service unavailable"`.
  - `create_pending_upload` raises `CodedHTTPException` 503 with code `storage_unavailable`.
- [ ] **Step 2: Run `cd backend && uv run pytest tests/test_upload_url.py -q`. Expected: fail (import error).**
- [ ] **Step 3: Implement.** Copy the error handling from `repositories/student_exams.py`. Mark the `create_pending_upload` body with `# shortcut: no pending-upload storage until contract C1 is decided (schema owner); replace with the C1 RPC.`
- [ ] **Step 4: Run the same command. Expected: pass.**
- [ ] **Step 5: Commit** `feat: upload repository with eligibility RPC; pending state waits on C1 (task 9.3)`.

### Task 3: Schemas, service, controller, route

**Files:**
- Create: `backend/src/schemas/uploads.py`, `backend/src/services/uploads.py`, `backend/src/controllers/uploads.py`
- Modify: `backend/src/app.py` (include the router), `backend/wrangler.jsonc` (vars `R2_RECORDINGS_BUCKET: "viva-dev-recordings"`, `R2_REPORTS_BUCKET: "viva-dev-reports"`)
- Test: `backend/tests/test_upload_url.py` (endpoint part)

**Interfaces:**
- Consumes: `UploadsRepository` (Task 2), and `presign_url` / `r2_object_url` from `storage/presign.py`.
- Produces:
  - `schemas.uploads.UploadUrlRequest`: aliased camelCase fields; `exam_id: StrictInt > 0`; `kind: Literal["video","report"]`; `content_type: StrictStr`; `size_bytes: StrictInt ≥ 1`.
  - `schemas.uploads.UploadUrlResponse`: `uploadId`, `uploadUrl`, `requiredHeaders: dict[str,str]`, `maxSizeBytes`, `expiresAt` (ISO 8601 UTC with `Z`).
  - `services.uploads.UploadsService.create_upload_url(user: CurrentUser, body: UploadUrlRequest, now: datetime) -> UploadUrlResponse`, plus the `uploads_service` dependency.
  - Constants `LIMITS = {"video": 524288000, "report": 26214400}`, `TYPES = {"video": {"video/webm": "webm", "video/mp4": "mp4"}, "report": {"application/pdf": "pdf"}}` and `URL_LIFETIME = 1800`.

- [ ] **Step 1: Write failing endpoint tests.** Override `current_user` like `signed_in()`, and override `uploads_repository` with a fake that has `eligibility()` (a configurable dict), a recording `create_pending_upload()`, and R2 attributes set. Assertions:
  - Success (video/webm, 1000 bytes):
    - 200 with `Cache-Control: no-store`.
    - `uploadUrl` starts with `https://acct.r2.cloudflarestorage.com/viva-dev-recordings/uploads/42/<STUDENT>/` (the fake sets `R2_ACCOUNT_ID="acct"`). Parsed with `parse_qs`, it has `X-Amz-Expires == "1800"` and `X-Amz-SignedHeaders == "content-length;content-type;host"`.
    - `requiredHeaders == {"Content-Type": "video/webm"}` and `maxSizeBytes == 524288000`.
    - `expiresAt` is 1800 s after the request.
    - The pending record has the same `uploadId`, key and `expires_at`.
  - A report goes to `viva-dev-reports` with `.pdf`.
  - A body `"studentId": OTHER` is ignored: the key holds `STUDENT`.
  - Each eligibility fact maps to its status and code, in the Global Constraints order. A body that fails two checks returns the earlier one.
  - Review Focus 1, 2, 3 and 5. For 5, the fake has no secrets → 503 `storage_unavailable`, and `"uploadUrl"` isn't in the body.
  - Video + `allow_multiple_attempts: false` + `has_submission` → 409 `resubmission_not_allowed`. A report in the same state → 200.
  - Instructor role → 403 `detail` body. Non-JSON content type → 400 `invalid_request`.
  - The real repository stub (no override for `create_pending_upload`) → 503 `storage_unavailable`.
- [ ] **Step 2: Run `uv run pytest tests/test_upload_url.py -q`. Expected: new tests fail.**
- [ ] **Step 3: Implement.**
  - **Controller:** reads the body itself, the same way `controllers/exams.py:read_body` does, so auth runs first. Cap the body at 4096 bytes (413). Map JSON or pydantic errors to `CodedHTTPException(400, ..., "invalid_request", details={"field": <first loc, by alias>})`. Then call the service with `datetime.now(timezone.utc)`, and set `no-store`.
  - **Service:** follows the Global Constraints order. Builds the key, calls `create_pending_upload` before presigning (contract §6 steps 5→7). Raises 503 `storage_unavailable` when an R2 attribute is missing or `presign_url` raises `ValueError`.
- [ ] **Step 4: Run `uv run pytest -q`. Expected: the whole backend suite passes (588 + new).**
- [ ] **Step 5: Commit** `feat: POST /UploadUrl with eligibility checks and presigned PUT (task 9.3)`.

### Task 4: Pyodide check and docs

**Files:**
- Modify: `docs/api/upload-contract.md` §6 (interim note: returns 503 `storage_unavailable` until C1) and §12 V1 (Pyodide result)
- Memory-bank `active-context.md` and `progress.md`: write the proposed text, then wait for Rahil's approval before applying (CLAUDE.md)

- [ ] **Step 1: Pyodide spike (throwaway, never committed).** There is no synthetic student token for the local Worker, so add a temporary `GET /_presign_probe` route that calls `presign_url` with dummy keys and returns the URL. Run `cd backend && uv run pywrangler dev` and `curl -s localhost:8787/_presign_probe`. Expected: 200, and `X-Amz-Signature` is 64 hex chars and equals the CPython output for the same inputs and fixed `now`. Then run `git checkout -- src` and confirm `git status` shows no source changes.
- [ ] **Step 2: Update the contract text** with the observed result (pass or fail and the error), then run `uv run pytest -q` again.
- [ ] **Step 3: Commit** `docs: UploadUrl interim 503 until C1; V1 Pyodide result (task 9.3)`.
- [ ] **Step 4: Show Rahil the memory-bank text. Apply and commit it only after approval.**

## Not in this plan

- The pending-upload limit (429) and pending-state storage: they need C1 (Anil). The open decision on issuing untracked URLs is recorded in §6. Interim: 503.
- `POST /CompleteUpload`, C2, and the cleanup job (task 9.4 and beyond).
- Hosted SQL apply, `wrangler secret put`, deploys, and pushing or opening a PR: each needs Rahil's explicit go-ahead.
