# Upload API Contract: `POST /UploadUrl` and `POST /CompleteUpload`

Sprint 1 task 9.2 (owner: Rahil Desai). Status: **proposed contract for team review**. Revised 2026-10-07 to match the team's endpoint decisions, `docs/Roles and Permissions.pdf`, and the merged database schema (`database/viva_schema.sql`). Revised again 2026-10-10 to match the Sprint 1 work: the schema (PR #7), the private R2 buckets (PR #4), the FastAPI Worker (PR #5), and the task 4.5 auth dependencies (PR #16). The upload endpoints themselves are not implemented yet.

This contract covers how a student gets a short-lived signed URL, uploads a file directly to Cloudflare R2, and tells the backend the upload is finished so the backend can verify it. It does not cover final submission, transcription, playback links, or grading.

The two endpoints are `POST /UploadUrl` (start an upload) and `POST /CompleteUpload` (verify a finished upload). Both names and methods are team decisions (section 1).

## 1. Sources and provenance

Sources checked: `docs/VIVA_Design_doc.pdf` (sections 2.3, 2.5, 2.6, 2.7, 2.12; Figure 1 on page 10; Figures 2–7 on pages 11–13, especially Figure 4 "Student Submission Flow" on page 12), `docs/Capstone Project Proposal.pdf` ("Student submission" flow), the Sprint 1 project plan (task 9.2; shared by the team, not stored in this repository), `docs/Roles and Permissions.pdf` (sections 2 to 4), and `database/viva_schema.sql` (merged in PR #7).

Each behavior in this contract falls into one of these groups:

| Group | Meaning |
| --- | --- |
| **Documented** | Required or shown by the project documents or the merged schema above. |
| **Team decision** | Agreed by the team for this contract (T1 to T6 below). |
| **Contract decision** | A task 9.2 engineering decision. The documents don't specify it, and it doesn't change another task's scope or a product decision; the reason is given here. Teammates may still comment in review. |
| **Open** | Still needs schema or backend work, an owner, or an implementation check (section 12). |

### What the documents specify (Documented)

- The backend creates a short-lived, secure upload link, and the browser uploads straight to R2 so the file does not pass through the backend (design 2.6; Figure 4).
- `/UploadUrl?examId=...` is handled by the Assignment Service (design 2.3; Figure 4). The design shows it with the GET method; the team chose `POST` (T1).
- The Media Service generates the signed R2 upload URL at the Assignment Service's request (Figure 4).
- After the upload, the Media Service builds metadata and inserts it into Postgres (student, exam, R2 key), and the student sees a confirmation (Figure 4). Only the video's location and details are stored in Postgres (design 2.6).
- "After a video is uploaded, the backend places a job on a Cloudflare Queue." The worker marks the submission "ready for grading"; a failed job is retried, then the submission shows an error status (design 2.7; Table 2).
- R2 stores both videos and PDF files; Table 2 says "uploaded written reports" (Figure 1; design Table 2).
- Cloudflare Queues hold "one transcription job per submission" (design Table 2).
- "Re-recording remains available before final submission" (design 5.3; Figure 10). Exams have due dates (design 5.2; Figure 9).
- The account role (`student`, `instructor`, or `admin`) comes from `app_metadata.role` in the verified login token. An empty value means `student`. TA is only a course role, so a TA's account role is `student` (Roles 2).
- The backend checks every request in four steps and stops at the first failure: logged in and account active (401), account role (403), course role (403), assignment or ownership (403). Identity and role come only from the verified token, never from the request body. Every permission failure returns 403, including a record the caller isn't allowed to see. 404 means the record does not exist (Roles 3).
- Upload URL permission: students only, "Own: rostered, published, before due date". `POST /CompleteUpload`: students only, "Own" (Roles 4.3).
- Schema: `exams` has `is_published`, `due_at`, and `allow_multiple_attempts` ("whether a student may resubmit before the deadline. Only the latest submission is active"). The exam roster is `exam_assignments` (`status` `active` or `removed`); rostering a student also enrolls them in the course.
- Schema: a `submissions` row holds one `video_r2_key` (required) and an optional `report_r2_key`. A student may resubmit before the deadline; only one submission per student and exam has `is_active = TRUE`, and older ones are kept with `is_active = FALSE`. New rows start with `status = 'uploaded'` ("file stored, waiting for transcription").
- Schema: `exams.id`, `questions.id`, and `submissions.id` are `BIGINT`; `users.id` is the Supabase Auth `UUID`.
- The backend for Sprint 1 is FastAPI on Cloudflare Python Workers (Sprint 1 plan, task 1.3; merged). Design section 4.1 and Figure 1 say Flask; this contract follows the Sprint plan.
- Mock oral exams for development are 5 to 10 minutes each (Sprint 1 plan, task 5.1).

### Team decisions (2026-10-07)

- **T1.** Starting an upload is `POST /UploadUrl`. It checks the caller, signs a pending-upload token (T6) and returns it with a presigned R2 upload URL.
- **T2.** Completion is `POST /CompleteUpload`, the name used in the Roles and Permissions document.
- **T3.** After the browser uploads to R2, `POST /CompleteUpload` reads the signed `uploadId` token (T6), inspects the real object in R2, compares its actual size and content type with the expected values, rejects a mismatch, records the verified metadata, and links the upload to the student's submission. This is Figure 4's "insert metadata into Postgres" step. Metadata comes from the server's own check of R2, never from the browser.
- **T4.** Students may resubmit before the deadline, following the schema (`exams.allow_multiple_attempts`, `submissions.is_active`). Completing an upload does not lock or finalize the submission. The deadline applies at both endpoints: an upload has to be completed before it, not just started.
- **T5.** `POST /CompleteUpload` does not queue transcription. (Still true. Since 2026-11-07 nothing queues it: the transcription worker polls for submissions in status `uploaded`; see section 8, "Transcription starts by polling".)
- **T6.** Pending upload state must persist between `POST /UploadUrl` and `POST /CompleteUpload`. Revised 2026-11-04, approved by the schema owner (Anil Kommineni): it persists in a signed token instead of a database row. `uploadId` is that token (HMAC-SHA256 over the caller, `examId`, `kind`, expected `contentType` and `sizeBytes`, object key, and expiry), so `POST /CompleteUpload` trusts only what `POST /UploadUrl` signed. C1 is closed.

### Outside this contract

How transcription starts was settled on 2026-11-07 (G1, section 12): verified video → new active submission in status `uploaded` → the transcription worker claims it by polling. There is no separate finalization step or queue.

## 2. Figure 4 reconciliation

### How to read Figure 4

- **`POST /UploadVideo (video → signed URL)` is the browser's upload to R2, not a backend endpoint.** In Figure 4 the arrow runs from the frontend lane directly to R2's "Store video object" and passes the Auth, Assignment, and Media Service lanes without stopping. The Capstone proposal text shows the same order ("POST /UploadVideo -> R2 video storage").
- **R2 then signals completion to the Media Service** ("Upload complete"). The Media Service builds metadata, inserts it into Postgres, receives a `submission_id`, marks "Submission recorded", and returns `200 OK` to the frontend.
- Figure 1 (page 10) lists a **Media Controller** with an operation labeled "Upload Media". That's a controller label, not a path. The completion endpoint here is `POST /CompleteUpload` (T2).
- Figure 4 shows only the success path. It shows no failures, retries, expiry, or verification.

### Service responsibilities

| Responsibility | Owner | Basis |
| --- | --- | --- |
| Client-facing `POST /UploadUrl` | Assignment Service | Path and owner documented (design 2.3; Figure 4); method is T1 |
| Exam and roster checks for the request | Assignment Service | Contract decision: it owns exams (design 2.3) |
| Signed URL generation | Media Service | Documented (Figure 4) |
| R2 storage concerns (keys, objects, deletion) | Media Service | Documented for signing and object reads (Figures 4, 6); key and deletion ownership is a contract decision |
| Upload metadata | Media Service | Documented (Figure 4 metadata insert; Figure 1 "Media Repository" and "Media Metadata") |
| Pending upload state | Media Service | Signed upload token returned as `uploadId` (T6, revised 2026-11-04); no database row |
| `POST /CompleteUpload` handling and R2 verification | Media Service | Completion handling is documented (Figure 4); verification is T3; Figure 1 lists "Upload Media" under the Media Controller |

These are logical services inside one backend (design 2.3). The Media Service appears in Figures 1–7 but not in the design text's service list (section 2.3, Table 2). This contract does not specify how they call each other internally or how they are deployed.

### Deliberate departures from Figure 4

| # | Figure 4 | This contract | Why |
| --- | --- | --- | --- |
| D1 | Browser `POST`s to the signed URL | Browser `PUT`s to the signed URL | Cloudflare's R2 documentation (checked 2026-09-29) lists presigned-URL support for `GET`, `HEAD`, `PUT`, and `DELETE`, and says presigned `POST` form uploads are not supported. The design's own Figure 3 also writes R2 objects with `PUT`. We read Figure 4's `POST` as a label for the upload step, not a required HTTP method. |
| D2 | R2 notifies the Media Service that the upload is complete | The browser calls `POST /CompleteUpload`, and the backend verifies the object in R2 | Per Cloudflare's docs (checked 2026-09-29), R2 event notifications are delivered to a Cloudflare Queue for a consumer Worker, not directly to an HTTP service. No queue consumer exists yet. Figure 4 also shows a `200 OK` confirmation reaching the frontend, and a browser completion request is what carries that response. The backend still never trusts the browser's claim: it checks the object itself (section 8, T3). Notification latency and delivery guarantees were **not verified**. Notifications could be added later as a safety net for uploads whose completion call never arrives; this contract doesn't require them. |
| D3 | The upload record is first written at completion ("INSERT metadata") | The expectation is signed into `uploadId` when the URL is issued (T6); the submission row is written at completion | Verification needs a server-side expectation (owner, server-chosen key, declared type and size, expiry) so the backend never relies on a key or size reported by the client. Pending state also makes expiry, cleanup of abandoned objects, and the pending-upload limit possible. Figure 4's metadata insert still happens: completion records the verified details and links the upload to the submission (T3, T6). |
| D4 | A successful upload means "Submission recorded" | Stages are separated: stored object → verified upload → later submission/finalization (section 8) | Rejects bad files before they count, and avoids treating an unverified object as a submission. A verified video becomes the student's active submission, which they can replace before the deadline (T4). There is no separate finalization step: the worker transcribes the active submission (G1, resolved 2026-11-07). |
| D5 | Video only | Video and PDF report uploads use the same flow (`kind`) | R2 stores PDFs (Figure 1), and the schema has `submissions.report_r2_key`. The documents don't show a report-upload flow, so reusing this one is a contract decision. |
| D6 | Success path only | Adds failure handling, retries, expiry, idempotency, limits, and error codes | Required by task 9.2 ("including failed uploads"). All of it is a contract decision. |
| D7 | Figure 4, the task 9.2 title, and the Roles document use the GET method for `/UploadUrl` | `POST /UploadUrl` with a JSON body | Team decision T1. Issuing a URL signs a new token and object key (D3), so the request isn't safe or idempotent. `POST` keeps caches, prefetchers, and retries from creating records by accident. The path and the Assignment Service owner stay as documented. |

## 3. Flow overview

```text
Browser            Assignment Svc          Media Svc                R2           Postgres      Queue
  | POST /UploadUrl ---->|                      |                     |               |             |
  |                      | auth, exam checks    |                     |               |             |
  |                      |-- request URL ------>|                     |               |             |
  |                      |                      | sign token          |               |             |
  |                      |                      | presign PUT         |               |             |
  |                      |<-- uploadId, url ----|                     |               |             |
  |<-- 200 --------------|                      |                     |               |             |
  | PUT file (signed URL) -------------------------------------------->|               |             |
  |<------------------------------------------------------ 200 / error |               |             |
  | POST /CompleteUpload {uploadId} ----------->|                     |               |             |
  |                                             | HEAD object ------->|               |             |
  |                                             | compare size/type   |               |             |
  |                                             | record verified metadata,            |             |
  |                                             | link to submission ----------------->|             |
  |<-- 200 verified ----------------------------|                     |               |             |
  |                                                                                                 |
  | (later) the transcription worker polls and claims the `uploaded` submission (G1, resolved)     |
```

The client's `PUT` success is never trusted on its own. The backend marks an upload usable only after inspecting the stored object itself.

## 4. Conventions

- **Paths (Documented):** the design documents consistently use PascalCase paths with no prefix (`/Login`, `/Exams`, `/UploadUrl`, `/SubmitScore`, ...). This contract follows that and adds no version prefix. API-wide versioning, if any, belongs to the general API contracts (task 6.1, Sprint 2).
- **JSON field casing (Contract decision):** the figures are inconsistent. Query and request fields are camelCase (`examId`, `submissionId`), while response fields are snake_case (`upload_url`, `submission_id`, `access_token`). This contract uses camelCase everywhere, so Figure 4's `upload_url` appears here as `uploadUrl`. Task 6.1 should adopt or replace this convention for the whole API.
- **Format (Contract decision):** JSON bodies in UTF-8. Timestamps are ISO 8601 UTC (`2026-10-05T14:30:00Z`).
- **IDs (Documented by the schema):** `examId` and `submissionId` are JSON integers (`exams.id` and `submissions.id` are `BIGINT`). User IDs are UUIDs (`users.id`), but no request carries one: the caller's identity comes from the token. `uploadId` is an opaque string issued by the server (the examples use a UUID); how it's stored depends on C1.
- **Authentication:** every request to both backend endpoints must send `Authorization: Bearer <Supabase access token>` (token use is Documented, design 2.4). The signed R2 URL carries no user identity and must not receive the bearer token.
- **Request ID (Contract decision):** every response includes an `X-Request-Id` header, which is also echoed in error bodies, for log correlation.

### Error envelope (Contract decision)

All non-2xx responses from these endpoints use one shape, except the step 1 and 2 auth failures in section 5, which keep FastAPI's `{"detail": "..."}` body:

```json
{
  "error": {
    "code": "upload_expired",
    "message": "The upload window has closed. Request a new upload URL.",
    "retryable": false,
    "details": {},
    "requestId": "b1f0c2d4-..."
  }
}
```

- `code` is a stable, machine-readable string. Clients branch on `code`, not `message`.
- `message` is safe to show to the user. It never includes object keys, tokens, or other students' data.
- `retryable: true` means the same request may succeed later without changes.

## 5. Authentication and authorization

The checks follow the four-step order in the Roles and Permissions document (Documented, Roles 3) and stop at the first failure. Steps 1 and 2 are the task 4.5 auth dependencies in `backend/src/core/auth.py` (PR #16): `current_user` and `require_account_role("student")`. Steps 3 and 4 are checks inside these endpoints, and their error codes are a Contract decision.

| Step | Check | Failure |
| --- | --- | --- |
| 1. Logged in | Bearer token present, and Supabase Auth accepts it (valid, not expired) | `401` |
| | Account is not banned in Supabase Auth (deactivation bans the account, Roles 6.6) | `401` |
| | Supabase Auth unreachable, or its response is malformed | `503` |
| 2. Account role | `app_metadata.role` in the verified token is `student` (empty counts as `student`) | `403` |
| 3. Exam and roster | The exam exists | `404 exam_not_found` |
| | The caller's course role (`enrollments.course_role`) in the exam's course is `student` | `403 not_course_student` |
| | The caller has an `active` row in `exam_assignments` for the exam | `403 not_rostered` |
| | The exam is published (`is_published`) | `403 exam_not_published` |
| | The deadline (`due_at`, if set) hasn't passed at the time of this request | `403 exam_closed` |
| 4. Ownership | (`POST /CompleteUpload` only) `uploadId` is a valid token this server signed | `404 upload_not_found` |
| | (`POST /CompleteUpload` only) The upload belongs to the caller | `403 not_owner` |

- The caller's user ID and role come only from the verified token. Any user ID or role in the request body is ignored.
- 404 is used only when the exam or upload does not exist. An existing record the caller may not use is always 403 (Roles 3).
- Steps 1 and 2 return FastAPI's default error body, `{"detail": "..."}`, not the error envelope in section 4 (PR #16). Clients handle those by HTTP status: 401 means sign in again, 403 means wrong account role, and 503 means try later.
- Instructors and admins fail step 2. A TA's account role is `student`, so step 2 lets them through. Step 3 then rejects a TA of the exam's course with `403 not_course_student`: the schema's roster trigger leaves an existing TA enrollment unchanged, so a roster row alone doesn't prove the caller is a student in the course (Roles 3, step 3).
- Both endpoints run all of step 3. `POST /CompleteUpload` checks the deadline again using the time of the completion request, so a URL issued just before the deadline can't be used to complete an upload after it (T4). The Roles matrix lists only "Own" for completion; the extra step 3 checks come from the team's deadline rule and use the same 403 codes.
- The 403 code names, and treating "published" and "before due date" failures as 403, follow the Roles rule that every permission failure is 403. The code names themselves are a Contract decision.

## 6. `POST /UploadUrl`

Handled by the Assignment Service, which gets the signed URL from the Media Service (Documented). The method is `POST` (T1). This contract adds the signed upload token (D3, T6) and a presigned R2 `PUT` (D1).

### Request body

`examId` is Documented (Figure 4). The other fields are Contract decisions.

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `examId` | integer | yes | `exams.id`. Exam must exist, be published, have the caller on its roster, and be before its deadline (section 5). |
| `kind` | enum | yes | `video` or `report` (D5). |
| `contentType` | string | yes | `video`: `video/webm` or `video/mp4`. `report`: `application/pdf`. Send the base type without parameters: browser recorders report values like `video/webm;codecs=vp8,opus`, and the client drops everything from `;` on. |
| `sizeBytes` | integer | yes | From `1` to the kind's maximum (see limits). The real size is checked again at completion. |

There is no question field. The schema stores one video and one report per submission, with no link to a question, so an upload covers the whole exam.

Example:

```http
POST /UploadUrl
Authorization: Bearer eyJ...
Content-Type: application/json

{ "examId": 42, "kind": "video", "contentType": "video/webm", "sizeBytes": 184320000 }
```

### Server behavior

1. Run the checks in section 5.
2. Assignment Service: validate the parameters.
3. If `kind` is `video`, the exam doesn't allow multiple attempts (`allow_multiple_attempts = FALSE`), and the student already has a submission for it, reject with `409 resubmission_not_allowed`. A report can still be attached to that submission.
   If `kind` is `report` and the student has no submission for the exam yet, reject with `409 submission_required` (C2, resolved 2026-11-11): a report is linked to the active submission, so the video is completed first.
4. (Removed 2026-11-04.) There is no pending-upload limit: tokens are not stored, so nothing counts them.
5. Media Service: sign the pending-upload token (T6) with the caller (from the session), `examId`, `kind`, the declared `contentType` and `sizeBytes`, the object key, and an expiry of `expiresAt` plus the completion window (section 9). Return it as `uploadId`.
6. Generate the object key server-side. Clients never choose keys. Proposed shape: `uploads/{examId}/{studentUserId}/{uploadId}.{ext}`, using IDs only (no names or emails). The server also picks the bucket from `kind`: `video` goes to the recordings bucket and `report` to the reports bucket (the two private R2 buckets in `infra/terraform`). The client never names a bucket, and the deployed bucket names are backend configuration, not part of this API.
7. Media Service: presign an R2 `PUT` with `Content-Type` and `Content-Length` (equal to `sizeBytes`) in the signed headers, so R2 rejects a different type or size. Whether R2 enforces a signed `Content-Length` is part of V1.

Each call signs a new token and a new object key, so a client should not repeat it blindly; an unused upload simply expires (section 9). The response must be `Cache-Control: no-store`.

Implementation status (2026-11-04, task 9.3): the endpoint runs the section 5 checks and steps 2, 3, 5, 6 and 7. A missing R2 setting or token secret (`UPLOAD_TOKEN_SECRET`) returns `503 storage_unavailable`.

It also differs from section 4. Errors use the existing backend shape, `{"detail", "code", ...}` with `details` where listed, not the `{"error": {...}}` envelope, and there is no `X-Request-Id` header. `docs/api/upload-assignment-contract.md` (D7) notes that the team still has to pick one error shape for new endpoints. Open decision: which error shape do the upload endpoints use? Options: the section 4 envelope, or the existing `{"detail", "code"}` shape. Interim: the existing shape. Clients branch on HTTP status plus `code`.

### `200 OK`

```json
{
  "uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e",
  "uploadUrl": "https://<account>.r2.cloudflarestorage.com/<bucket>/uploads/...?X-Amz-Signature=...",
  "requiredHeaders": {
    "Content-Type": "video/webm"
  },
  "maxSizeBytes": 524288000,
  "expiresAt": "2026-10-05T15:00:00Z"
}
```

- The client sends the file with `PUT`, exactly the `requiredHeaders`, and no `Authorization` header. The browser sets `Content-Length` itself, so it isn't in `requiredHeaders`; the file must be exactly `sizeBytes` long.
- `uploadUrl` is a secret for its lifetime. Do not log it or store it beyond the upload attempt.

### Errors

| Status | `code` | `retryable` | When |
| --- | --- | --- | --- |
| 400 | `invalid_request` | no | Missing or malformed parameter; `details.field` names it. |
| 400 | `unsupported_content_type` | no | `contentType` not allowed for `kind`. |
| 401 | none (`detail` body) | no | Section 5, step 1. |
| 403 | none (`detail` body) | no | Section 5, step 2: not a student account. |
| 403 | `not_course_student` / `not_rostered` / `exam_not_published` / `exam_closed` | no | See section 5. |
| 404 | `exam_not_found` | no | No exam with this `examId`. |
| 409 | `resubmission_not_allowed` | no | A video for an exam that allows one attempt, when the student already has a submission. |
| 409 | `submission_required` | no | A report before any video: complete the video first. |
| 413 | `file_too_large` | no | `sizeBytes` is over the kind's limit; `details.maxSizeBytes` is included. |
| 429 | `too_many_pending_uploads` | yes | Not used since 2026-11-04 (no pending-upload limit; see section 6 step 4). |
| 503 | none (`detail` body) | yes | Supabase Auth unavailable (section 5, step 1). |
| 503 | `storage_unavailable` | yes | Presigning failed, or R2 or the upload token secret is not configured. |

## 7. Direct upload to R2

This is the step Figure 4 labels `POST /UploadVideo`. It uses `PUT` (D1), and the file goes from the browser straight to R2.

```http
PUT <uploadUrl>
Content-Type: video/webm

<file bytes>
```

This request goes to R2, not the backend, so R2 produces the response (not the error envelope above).

| R2 result | Meaning | Client action |
| --- | --- | --- |
| `200` | Object stored | Call `POST /CompleteUpload`. |
| `403` (signature/expired) | URL expired, or headers differ from `requiredHeaders` | Request a new URL with `POST /UploadUrl`. |
| Network error / `5xx` | Transient failure | Retry the same URL with backoff while still before `expiresAt` (section 9). |

The MVP uses a single `PUT`; R2's single-request limit is well above our file limits. Multipart or resumable upload is out of scope.

## 8. `POST /CompleteUpload`

This is the browser's signal that the direct upload finished (D2). The Media Service checks the real object in R2 against what the signed `uploadId` promised, and only then records it and links it to the student's submission (T3).

### Upload stages

| Stage | Meaning | Set by |
| --- | --- | --- |
| Stored object | Bytes exist in R2. Not trusted and not linked to any submission. | R2 `PUT` |
| Verified upload | The backend checked the object against its signed `uploadId` and recorded the verified metadata. A video becomes the student's active submission for the exam; a report is attached to that submission. The student can replace it with a newer upload before the deadline (T4). | This endpoint |
| Transcription | The worker claims the active submission while its status is `uploaded` (schema section 22). | `POST /internal/transcription/next`, polled by the worker (G1, resolved 2026-11-07) |

### Linking to the submission

Completion uses the merged `submissions` table as it is:

- **Video:** a new `submissions` row is created for the exam and student, with `video_r2_key` set to the verified object's key and `is_active = TRUE`. If the student already had an active submission for the exam, it's set to `is_active = FALSE` and kept, as the schema describes. The new row starts with the schema's default `status = 'uploaded'`.
- **Report:** the report is stored in the reports bucket (`viva-dev-reports`) and linked to the student's **active** submission for the exam through `submissions.report_r2_key`, with `submissions.report_uploaded_at` as its `verifiedAt` (`viva_report_attach`, schema section 25). Decided 2026-11-11 by the schema owner (C2):
  - The video comes first. A report with no submission yet gets `409 submission_required`; the frontend already uploads the videos before the report.
  - One report per submission. A newer report replaces the older key, and the older object stays in R2 (retention, R1).
  - A newer video creates a new submission without a report, so the student attaches the report again. The older submission keeps its report.
  - Attaching a report doesn't change the submission's `status`, and it is refused once the exam's grades are approved (`409 grades_locked`).

### Transcription starts by polling (T5, G1 resolved 2026-11-07)

This endpoint doesn't queue or call anything for transcription. The new submission starts with `status = 'uploaded'`, and that status is the job: the self-hosted WhisperX worker polls `POST /internal/transcription/next`, which claims the oldest active submission in `uploaded` (`viva_transcription_claim`, schema section 22). Decision: `memory-bank/decisions-and-open-questions.md`, 2026-11-07 (signed off by Rahil Desai, the 10.1 owner); contract: `docs/api/transcription-jobs-contract.md`.

- Only the active submission is transcribed. A video replaced before it is claimed is never claimed (`is_active = TRUE` is required), and one replaced while the worker is on it is not saved: `viva_transcript_save` refuses an inactive submission (409). The new video is claimed on its own.
- There is no separate Submit or finalization step on the server. The frontend's Submit answers builds its receipt from the `/CompleteUpload` replies (`confirmVerifiedUploads` in `frontend/src/lib/submissionApi.ts`).
- One transcript per submission and retries (design Table 2 and 2.7) are handled by the claim: three attempts, then status `error`; saving the same result twice replaces it.
- A report doesn't change the status, so it never starts a transcription.

### Request

```http
POST /CompleteUpload
Authorization: Bearer eyJ...
Content-Type: application/json

{ "uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e" }
```

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `uploadId` | string | yes | Returned by `POST /UploadUrl` to this caller. |

The client does not send size, type, or key. The backend reads those from the signed `uploadId` and from R2.

### Server verification (T3)

1. Authenticate and authorize the caller before anything else: run steps 1 and 2 of section 5, then check the `uploadId` signature (`404 upload_not_found` if it is not a token this server signed), its expiry (`410 upload_expired`), and that it was issued to this caller (`403 not_owner`). The exam, course-student and roster checks (`404 exam_not_found`, `403 not_course_student`, `403 not_rostered`) run in the database call of step 8, after the R2 check.
2. If an earlier completion of this upload succeeded (status `verified`, or `superseded` by a newer video), return that stored result (idempotent; see below). This is the only case allowed after the deadline. An upload that was never verified can't be completed after the deadline (step 4).
3. If the token has expired, reject it (`410`). No failed or expired status is stored.
4. Check that the exam is still published and that the deadline hasn't passed at the time of this request (the rest of step 3 in section 5). If the deadline has passed, return `403 exam_closed`; the upload is not verified or linked, and it is cleaned up when its completion window ends (section 9).
5. `HEAD` the object in R2, in the bucket for its `kind` and using the stored key, and read its actual metadata:
   - the object must exist, else `422 object_missing` (the token stays usable until it expires, so the client can finish or retry the `PUT`);
   - the actual size must be `> 0`, `<= maxSizeBytes`, and equal to the expected `sizeBytes`, else `422 object_size_mismatch`;
   - the actual `Content-Type` must equal the expected type, else `422 object_type_mismatch`.
6. Recommended: read the first bytes (ranged `GET`) and confirm the file signature matches the type (WebM/EBML, MP4 `ftyp`, PDF `%PDF-`). A mismatch is `422 object_type_mismatch`.
7. For a video, if the exam doesn't allow multiple attempts and the student already has a submission (for example, another of their uploads was verified first), reject with `409 resubmission_not_allowed`.
8. Link the upload in one database call (`viva_upload_complete`, schema section 19), in one transaction: recheck the account, exam, course-student and roster rules; lock the student's roster row so their completions run one at a time; if a submission already holds this object key, return it (step 2, allowed after the deadline); otherwise check published, deadline (step 4) and single attempt (step 7), set the older active submission to `is_active = FALSE`, and insert the new one. `submissions.uploaded_at` is `verifiedAt`. Implementation order: the R2 check (step 5) runs before this call, so a replay re-checks R2 and `422 object_missing` can come before a roster or deadline `403`; only the token's own student can reach either.
   For a report, the same call is `viva_report_attach` (schema section 25): the same account, exam, roster, replay, published and deadline checks, then the student's active submission must exist (`409 submission_required`) and the exam's grades must not be approved (`409 grades_locked`); `report_r2_key` and `report_uploaded_at` are set on it.
9. Do not queue or call transcription (T5). The worker finds the new `uploaded` submission by polling.

Failures in steps 5 (size or type), 6, and 7 are permanent for that object: nothing is stored, and the student must request a new URL. The object stays in R2 until the cleanup job removes it (section 11).

`verifiedAt` is `submissions.uploaded_at` for a video and `submissions.report_uploaded_at` for a report. The verified size and content type are not stored; they are in the signed token and the R2 object.

### `200 OK`

```json
{
  "uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e",
  "submissionId": 1187,
  "kind": "video",
  "status": "verified",
  "sizeBytes": 184320000,
  "contentType": "video/webm",
  "verifiedAt": "2026-10-05T14:41:12Z"
}
```

`sizeBytes` and `contentType` here are the verified values from R2. Transcription states (`transcribing`, `ready_for_grading`, `error`) come later and are read through submission endpoints, not this one.

### Idempotency (Contract decision)

The completion call is safe to repeat for the same `uploadId`:

- Already linked (a submission holds this object key, active or superseded): once the caller passes the checks in steps 1 and 8, return the same `200` body without creating another submission row or changing which submission is active. Knowing an `uploadId` is never enough on its own.
- Two completions of the same upload at once: the roster-row lock in step 8 runs them one after the other; the second finds the first's submission and returns it.

### Errors

| Status | `code` | `retryable` | When |
| --- | --- | --- | --- |
| 400 | `invalid_request` | no | Missing or malformed `uploadId`. |
| 401 | none (`detail` body) | no | Section 5, step 1. |
| 403 | none (`detail` body) | no | Section 5, step 2: not a student account. |
| 403 | `not_course_student` / `not_rostered` / `exam_not_published` / `exam_closed` / `not_owner` | no | See section 5. `exam_closed` means the deadline passed before completion. `not_owner` means the upload exists but belongs to another user. |
| 404 | `upload_not_found` | no | `uploadId` is not a token this server signed. |
| 404 | `exam_not_found` | no | The upload's exam no longer exists. |
| 409 | `upload_failed` | no | Not used since 2026-11-04 (no stored failed status). |
| 409 | `resubmission_not_allowed` | no | The exam allows one attempt and the student already has a submission. |
| 409 | `submission_required` | no | A report, but the student has no active submission for the exam: complete the video first. |
| 409 | `grades_locked` | no | A report after the exam's grades were approved. |
| 410 | `upload_expired` | no | The token's completion window closed. |
| 422 | `object_missing` | yes | No object in R2 yet (`PUT` not finished or failed). |
| 422 | `object_size_mismatch` | no | Empty, too large, or different from the expected size. |
| 422 | `object_type_mismatch` | no | Actual type or file signature differs from the expected type. |
| 503 | none (`detail` body) | yes | Supabase Auth unavailable (section 5, step 1). |
| 503 | `storage_unavailable` | yes | The R2 check failed. |

## 9. Failed uploads, retries, and expiration (Contract decision)

The design documents say links are "short-lived" (design 2.6) but give no values. Everything in this section is a Contract decision.

### Timers (proposed, configurable defaults)

These are server settings, not documented requirements. Exact values can change without changing the API; clients read `expiresAt` from the response instead of assuming a value.

| Setting | Proposed default | Reason |
| --- | --- | --- |
| Signed URL lifetime | 30 minutes | Covers a 500 MB file on a slow (~3 Mbps) connection. R2 checks the signature when the `PUT` starts, so an upload that has already started may finish after expiry. |
| Completion window | A grace period after `expiresAt`; exact length TBD (for example, 24 hours) | Allows completion after a crash, reload, or lost response. It never allows completion after the exam deadline (section 5). |
| Cleanup of unverified uploads | After the completion window | Unverified uploads become `expired`, and any stored object is deleted. |
| Cleanup of failed uploads | Next run of the cleanup job (section 11; not assigned) | Nothing is stored for a failed upload; its object stays in R2 until the cleanup job deletes it. |
| Superseded uploads | Not defined by this contract | The schema keeps older submission rows (`is_active = FALSE`), but that is a database rule, not an R2 retention rule. Whether and when their objects are deleted is part of the storage retention policy (R1). |

Retention of submitted recordings and reports, including superseded ones, is a product and privacy policy decision outside this contract (R1). This contract doesn't delete the active submission's files.

### Upload states

```text
uploaded --(completion passes)--> verified --(newer verified video)--> superseded  (object retention: R1)
   '--(check fails or token expires)--> nothing stored  (object removed by the cleanup job)
```

### Client retry rules

| Situation | Client behavior |
| --- | --- |
| `PUT` network error or R2 `5xx` | Retry the same URL up to 3 times with exponential backoff (1 s, 2 s, 4 s) while still before `expiresAt`. |
| `PUT` returns `403`, or the URL has expired | Call `POST /UploadUrl` again. The old upload expires on its own. R2 sends its expired-link `403` without CORS headers, so a browser reports a network error instead; treat a failed `PUT` at or after `expiresAt` as expired. |
| Completion response lost, or `5xx` | Retry `POST /CompleteUpload` with the same `uploadId`; completion is idempotent. |
| `422 object_missing` | Finish or retry the `PUT`, then call completion again. |
| `422` size/type mismatch, `410 upload_expired` | Do not retry; start over with `POST /UploadUrl`. |
| `409 resubmission_not_allowed` | Do not retry; the exam allows one attempt. |
| `409 submission_required` | Complete the video first, then upload the report again. |
| `409 grades_locked` | Do not retry; the exam's grades are approved. |
| `403 exam_closed` | Do not retry; the deadline has passed. |
| `429 too_many_pending_uploads` | Not used since 2026-11-04. |

The student UI must keep the local recording until completion returns `200`, so a failed upload never loses the student's answer. Error states shown to students should map from `code` (for example "Upload link expired, retrying" or "This file isn't a supported video").

### Limits (proposed, configurable MVP defaults)

These are not documented requirements. The server returns `maxSizeBytes`, so clients do not hard-code the limit.

| Limit | Proposed default |
| --- | --- |
| Video types | `video/webm`, `video/mp4` |
| Video max size | 500 MB (524288000 bytes) |
| Report types | `application/pdf` |
| Report max size | 25 MB (26214400 bytes) |
| Pending uploads per student per exam | 3 |

Why these values:

- Students record in the browser (design 5.3; Figure 10). Browser recorders produce WebM (Chrome, Firefox) or MP4 (Safari), so `video/quicktime` is not accepted. Uploading a pre-recorded file from disk is not a documented flow.
- Mock exams are 5 to 10 minutes (task 5.1). 500 MB for 10 minutes allows an average of about 6.7 Mbps, well above typical browser recording rates. One recording covers the whole exam (section 6), and at typical rates 500 MB fits a much longer exam.
- These are engineering limits, not product rules. Re-check them against the task 5.1 recordings once those exist; changing a number does not change the API shape.

## 10. Security notes

- The R2 buckets stay private. Only presigned URLs grant write access, and only to one server-chosen bucket and key.
- Presigning credentials (the R2 S3 API access key) exist only as Worker secrets and are never sent to the browser.
- Uploaded files are student education records. Do not log object keys together with student identity, signed URLs, or file contents.
- Verification uses the backend's signed `uploadId` token and the object's real metadata in R2, never a client-reported size, type, or key.
- Identity and role come only from the verified token (section 5).
- Viewing links for graders and students are separate short-lived `GET` URLs (design 2.6; not part of this contract).

## 11. Dependencies on other tasks (not implemented here)

| Dependency | Owner / task | What this contract assumes |
| --- | --- | --- |
| Backend app on Workers | Wei-Ju Li / 1.3 (merged) | The backend hosts both endpoints. It is FastAPI on Cloudflare Python Workers. Presigning must work in that runtime (boto3 may not; a small SigV4 signer may be needed). Not yet checked (V1). |
| Private R2 buckets | Cheng-Shun Chuang / 1.11 | The buckets exist and are private (`viva-dev-recordings` and `viva-dev-reports`, merged in PR #4). Task 9.1 (2026-10-25) declares a CORS rule on each bucket in `infra/terraform/main.tf` (`PUT` with `Content-Type` from the Pages origin, its previews and `localhost:5173`; applied by the Terraform state owner) and binds `viva-dev-recordings` to the Worker as `RECORDINGS_BUCKET`. S3 API credentials for presigning are stored only as the Worker secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. |
| Roles | Anil Kommineni / 4.2 | Done in `docs/Roles and Permissions.pdf`: account role in `app_metadata.role`, the four-step check order, and the 403/404 rule (section 5). |
| Exams, rosters, submissions | Anil Kommineni / 3.1, 4.3 | Merged in `database/viva_schema.sql`: `exams`, `exam_assignments`, and `submissions` as used in sections 5, 6, and 8. C1 was resolved 2026-11-04 (section 12) and C2 on 2026-11-11 (schema section 25). |
| Auth dependencies | Rahil Desai / 4.5 (PR #16) | `current_user` and `require_account_role("student")` in `backend/src/core/auth.py` handle steps 1 and 2 in section 5: one `401`, a `403` for the account role, and a `503` when Supabase Auth is unavailable, each with FastAPI's `detail` body. |
| Cleanup of abandoned objects | **Not assigned** | A scheduled job (for example a Worker Cron Trigger) deletes R2 objects under `uploads/` that no submission references once their completion window has passed (section 9). Until it exists, abandoned objects stay in R2. |
| When transcription starts (G1) | Rahil Desai / 10.1, resolved 2026-11-07 | No finalization step: the worker polls for submissions in status `uploaded` (section 8). |
| Transcription worker | Rahil Desai / 10.1-10.4 (PR #49) | Self-hosted WhisperX on CS Launch; claim, save and retry in schema section 22. |
| Wider API contracts | Anil Kommineni / 6.1 (Sprint 2) | The error envelope and conventions here should be aligned with, or adopted by, the general contracts. |

## 12. Open items and resolved decisions

### Schema and backend dependencies

- **C1. Pending upload state storage.** Resolved 2026-11-04 without a table, approved by the schema owner (Anil Kommineni): the pending state travels in the signed `uploadId` token (T6), and `POST /CompleteUpload` links the video through `viva_upload_complete` (`database/viva_schema.sql` section 19), which relies on the unique `submissions.video_r2_key` for idempotency. Trade-offs: no pending-upload limit, a token can't be revoked before it expires, and abandoned objects need the cleanup job.
- **C2. Verified metadata and reports in `submissions`.** Resolved 2026-11-11 by the schema owner (Anil Kommineni): reports are stored in the reports bucket and linked to the active submission (section 8, "Linking to the submission"; schema section 25). The video comes first, a newer report replaces the older one, and a newer video starts without a report. Verified size and content type are not stored (they are in the signed token and the R2 object).

### Ownership gap

- **G1. Submission/finalization and transcription queueing.** Resolved 2026-11-07: there is no finalization step or queue. A verified video creates the active submission in status `uploaded`, and the transcription worker claims it by polling (section 8, "Transcription starts by polling"). Only the active submission is transcribed; a replaced one is not claimed, and its result is not saved if the worker already had it.

### Policy question

- **R1. Retention of uploaded files.** No project document sets an R2 retention or deletion policy for submitted or superseded recordings and reports; the infrastructure README lists the retention/deletion policy as still needing design. Keeping older `submissions` rows inactive doesn't by itself decide whether their objects stay in R2.

### Implementation checks

- **V1. R2 presigning in the backend runtime (task 1.3).** Confirm the FastAPI app on Cloudflare Python Workers can presign R2 `PUT` URLs, with boto3 or a small SigV4 signer, and that R2 rejects a `PUT` whose `Content-Length` differs from the signed value (section 6, step 7). Status 2026-10-25 (task 9.1): a stdlib SigV4 signer (`backend/src/storage/presign.py`, no boto3) reproduces AWS's documented presigned-URL signature in unit tests. `backend/scripts/r2_presign_check.py` checks upload, signed-length rejection, CORS (including the PR-preview wildcard origin), expiry, and whether the expired-link 403 carries CORS headers against live R2; on 2026-10-25 it ran against live R2 with an Object Read & Write token scoped to both buckets: upload, signed-length rejection (403), expiry (403), foreign-origin refusal and cleanup passed; the two CORS checks (preflight, preview origin) failed because no CORS rules existed yet. On 2026-10-27, after the `main.tf` CORS rule was set on both buckets, all 7 checks passed, and the expired-link 403 carried no CORS headers. On 2026-10-25 (task 9.3) the signer ran inside the local Workers (Pyodide) runtime under `pywrangler dev` and produced the same signature as CPython for the same inputs.
- **V2. Limits and timers.** Re-check the proposed defaults in section 9 against the task 5.1 recordings.

### Resolved

Team decisions T1 to T6 (section 1) are settled. These were settled as well:

| Question | Result | Basis |
| --- | --- | --- |
| Recording per exam or per question | One video (and optional report) per submission for the whole exam | Follows from the schema: `submissions` has one video key and no question link. Per-question recordings would need a schema change |
| Who may upload | Student accounts with a `student` course role in the exam's course and an active `exam_assignments` row, for a published exam before its deadline, checked at both endpoints | Roles 3, 4.3; schema; team deadline rule (T4) |
| ID types | `examId` and `submissionId` are integers (`BIGINT`); `uploadId` is an opaque string | Schema; sending them as JSON integers is a Contract decision |
| JSON casing | camelCase | Contract decision (section 4); task 6.1 may adopt it API-wide |
| Version prefix | None | Documented paths have no prefix (section 4); versioning is left to task 6.1 |
| Size and type limits | Section 9 proposed defaults; no `video/quicktime` | Contract decision; configurable (V2) |
| Cleanup of temporary uploads | Failed and expired objects are deleted after configurable periods; superseded objects are left to the retention policy (R1) | Contract decision |
| R2 event notifications | Not used; possible future safety net | Contract decision D2 |
