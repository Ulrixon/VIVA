# Upload API Contract: `/UploadUrl` and upload completion

Sprint 1 task 9.2 (owner: Rahil Desai). Status: **proposed contract for team review**, revised 2026-09-29 to adopt engineering defaults and current MVP assumptions (sections 1 and 12). Nothing in this document is implemented yet.

This contract covers how a student gets a short-lived signed URL, uploads a file directly to Cloudflare R2, and tells the backend the upload is finished so the backend can verify it. It does not cover final exam submission, transcription, playback links, or grading.

The design and the task title say `GET /UploadUrl`. This contract recommends `POST /UploadUrl` (D7), which **needs team confirmation** (Q3) because it changes a documented method. The completion endpoint is `POST /UploadMedia`, a task 9.2 **working name**, not a path from the design: no project document names a completion endpoint.

## 1. Sources and provenance

Sources checked: `docs/VIVA_Design_doc.pdf` (sections 2.3, 2.5, 2.6, 2.7, 2.12; Figure 1 on page 10; Figures 2–7 on pages 11–13, especially Figure 4 "Student Submission Flow" on page 12), `docs/Capstone Project Proposal.pdf` ("Student submission" flow), and `docs/VIVA_Project_Plan_Sprint 1.pdf` (task 9.2).

Each behavior in this contract falls into one of three groups:

| Group | Meaning |
| --- | --- |
| **Documented** | Required or shown by the project documents above. |
| **Contract decision** | A task 9.2 engineering decision. The design documents do not specify it, and it does not change another task's scope or a product decision; the reason is given here. Teammates may still comment in review. |
| **MVP assumption** | A current implementation choice for the MVP where the documents are silent on a product question. It is not a documented fact or a final team decision, and may change after team discussion (A1–A3 below). |
| **Open** | Still needs a team decision, cross-task coordination, an owner, or an implementation check (section 12). |

### What the documents specify (Documented)

- The backend creates a short-lived, secure upload link, and the browser uploads straight to R2 so the file does not pass through the backend (design 2.6; Figure 4).
- `GET /UploadUrl?examId=...` is handled by the Assignment Service (design 2.3; Figure 4). This contract keeps the path and owner and recommends `POST` instead, pending team confirmation (D7, Q3).
- The Media Service generates the signed R2 upload URL at the Assignment Service's request (Figure 4).
- After the upload, the Media Service builds metadata and inserts it into Postgres (student, exam, R2 key), and the student sees a confirmation (Figure 4). Only the video's location and details are stored in Postgres (design 2.6).
- The backend checks that the user is logged in, has the right role, and sent valid input (design 2.3, 2.4).
- "After a video is uploaded, the backend places a job on a Cloudflare Queue." The worker marks the submission "ready for grading"; a failed job is retried, then the submission shows an error status (design 2.7; Table 2).
- R2 stores both videos and PDF files; Table 2 says "uploaded written reports" (Figure 1; design Table 2).
- Cloudflare Queues hold "one transcription job per submission" (design Table 2).
- The student view shows one question at a time and ends with the student confirming the submission requirements and submitting the exam. "Re-recording remains available before final submission" (design 5.3; Figure 10). Section 2.12 orders the steps as submit answer, then transcribe.
- Exams have due dates, set in the exam settings panel (design 5.2; Figure 9).
- Submissions are one row per student submission, holding the video location, the report, upload time, and processing status (design 2.5).
- Supabase Auth issues a token that carries the user's role, and the backend reads identity and role from it (design Table 2; section 2.12 step 1). Class membership is stored with users and courses (design 2.5); task 4.3 creates the enrollment tables, and task 4.5 reads the role from the token.
- The backend for Sprint 1 is FastAPI on Cloudflare Python Workers (Sprint 1 plan, task 1.3). Design section 4.1 and Figure 1 say Flask; this contract follows the Sprint plan.
- Mock oral exams for development are 5 to 10 minutes each (Sprint 1 plan, task 5.1).

### What the documents do not specify

The documents do **not** say whether clicking Submit locks the submission, whether a student can resubmit after Submit and before the due date, what happens at the due date, or exactly when transcription starts relative to Submit. Design 2.7 ties the job to upload, which is ambiguous once re-recording is allowed.

### Current MVP assumptions (pending team discussion)

These are the simplest behaviors consistent with the documented facts. They are **not** documented design facts or final team decisions. The team said it may first implement one behavior or let the instructor select attempts, and will discuss configurable or multiple attempts later.

- **A1.** Students may re-record before Submit (documented, design 5.3). For the MVP, clicking Submit makes the submission final and locked.
- **A2.** Transcription starts right after that Submit, as exactly one job for that submission, consistent with Table 2's "one transcription job per submission". This follows from A1; it is not stated directly by the documents.
- **A3.** Transcription does not wait for the due date. No scheduler or deadline-based finalization is added.

**Deferred:** instructor-configurable or multiple attempts, resubmission before the due date, and deadline finalization. This contract does not design them (see section 8, "Room for later attempt settings").

Everything else in this contract is either a **Contract decision** or **Open**. That includes failure handling, retries, expiry, idempotency, object verification, pending records, size and type limits, and report uploads.

## 2. Figure 4 reconciliation

### How to read Figure 4

- **`POST /UploadVideo (video → signed URL)` is the browser's upload to R2, not a backend endpoint.** In Figure 4 the arrow runs from the frontend lane directly to R2's "Store video object" and passes the Auth, Assignment, and Media Service lanes without stopping. The Capstone proposal text shows the same order ("POST /UploadVideo -> R2 video storage"). No design document defines a backend upload-completion endpoint.
- **R2 then signals completion to the Media Service** ("Upload complete"). The Media Service builds metadata, inserts it into Postgres, receives a `submission_id`, marks "Submission recorded", and returns `200 OK` to the frontend.
- **`/UploadMedia` does not appear as an endpoint path in any project PDF.** Figure 1 (page 10) lists a **Media Controller** with an operation labeled "Upload Media". That is a controller operation label, not a path.
- Figure 4 shows only the success path. It shows no failures, retries, expiry, or verification.

### Service responsibilities

| Responsibility | Owner | Basis |
| --- | --- | --- |
| Client-facing `/UploadUrl` | Assignment Service | Documented (design 2.3; Figure 4); `POST` is recommended here, pending confirmation (D7) |
| Exam and enrollment checks for the request | Assignment Service | Contract decision: it owns exams (design 2.3) |
| Signed URL generation | Media Service | Documented (Figure 4) |
| R2 storage concerns (keys, objects, deletion) | Media Service | Documented for signing and object reads (Figures 4, 6); key and deletion ownership is a contract decision |
| Upload metadata | Media Service | Documented (Figure 4 metadata insert; Figure 1 "Media Repository" and "Media Metadata") |
| Pending upload record | Media Service | Contract decision, following metadata ownership |
| Upload-completion handling and verification | Media Service | Completion handling is documented (Figure 4); verification is a contract decision; Figure 1 lists "Upload Media" under the Media Controller |

These are logical services inside one backend (design 2.3). The Media Service appears in Figures 1–7 but not in the design text's service list (section 2.3, Table 2). This contract does not specify how they call each other internally or how they are deployed.

### Deliberate departures from Figure 4

| # | Figure 4 | This contract | Why |
| --- | --- | --- | --- |
| D1 | Browser `POST`s to the signed URL | Browser `PUT`s to the signed URL | Cloudflare's R2 documentation (checked 2026-09-29) lists presigned-URL support for `GET`, `HEAD`, `PUT`, and `DELETE`, and says presigned `POST` form uploads are not supported. The design's own Figure 3 also writes R2 objects with `PUT`. We read Figure 4's `POST` as a label for the upload step, not a required HTTP method. |
| D2 | R2 notifies the Media Service that the upload is complete | The browser calls a backend completion endpoint, and the backend verifies the object in R2 | Per Cloudflare's docs (checked 2026-09-29), R2 event notifications are delivered to a Cloudflare Queue for a consumer Worker, not directly to an HTTP service. No queue consumer exists yet, and none is assigned in Sprint 1. Figure 4 also shows a `200 OK` confirmation reaching the frontend; a browser completion request is what carries that response. The backend still never trusts the browser's claim: it checks the object itself (section 8). Notification latency and delivery guarantees were **not verified**. Adding notifications later, as a safety net that reconciles uploads whose completion call never arrives, is a possible future enhancement and is not required by this contract. |
| D3 | The upload record is first written at completion ("INSERT metadata") | A pending upload record is created when the URL is issued | Verification needs a server-side expectation (owner, server-chosen key, declared type and size, expiry) so the backend never relies on a key or size reported by the client. The pending record also makes expiry, cleanup of abandoned objects, and the pending-upload limit possible. Figure 4's metadata insert still happens: completion fills in the verified details and links the upload to the submission. |
| D4 | A successful upload means "Submission recorded" | Stages are separated: stored object → verified upload → final submission (section 8) | Allows re-recording, rejects bad files before they count, and avoids treating an unverified object as a submission. Design 5.3 documents re-recording before final submission. Treating Submit as the point where the submission becomes final is MVP assumption A1; see section 8. |
| D5 | Video only | Video and PDF report uploads use the same flow (`kind`) | R2 stores PDFs (Figure 1), and students attach written reports (design 2.2, 2.5). The documents do not show a report-upload flow, so reusing this one is a contract decision. |
| D6 | Success path only | Adds failure handling, retries, expiry, idempotency, limits, and error codes | Required by task 9.2 ("including failed uploads"). All of it is a contract decision. |
| D7 | `GET /UploadUrl` (also the task 9.2 title) | `POST /UploadUrl` with a JSON body | Issuing a URL creates a pending record (D3) and counts toward the pending-upload limit, so the request is not safe or idempotent. `POST` keeps caches, prefetchers, and retries from creating records by accident. The path and the Assignment Service owner stay as documented. **Recommended, but needs team confirmation (Q3)** because the design and the task title name `GET`. If the team keeps `GET`, the same fields move to query parameters and the response must stay `Cache-Control: no-store`. |

## 3. Flow overview

```text
Browser            Assignment Svc          Media Svc                R2           Postgres      Queue
  | POST /UploadUrl ---->|                      |                     |               |             |
  |                      | auth, exam checks    |                     |               |             |
  |                      |-- request URL ------>|                     |               |             |
  |                      |                      | pending record -------------------->|             |
  |                      |                      | presign PUT         |               |             |
  |                      |<-- uploadId, url ----|                     |               |             |
  |<-- 200 --------------|                      |                     |               |             |
  | PUT file (signed URL) -------------------------------------------->|               |             |
  |<------------------------------------------------------ 200 / error |               |             |
  | POST /UploadMedia {uploadId} -------------->|                     |               |             |
  |                                             | HEAD object ------->|               |             |
  |                                             | mark verified, link to submission ->|             |
  |<-- 200 verified ----------------------------|                     |               |             |
  |                                                                                                 |
  | (later) student submits the exam: finalization, outside this contract --------------> enqueue  |
```

The client's `PUT` success is never trusted on its own. The backend marks an upload usable only after inspecting the stored object itself.

## 4. Conventions

- **Paths (Documented):** the design documents consistently use PascalCase paths with no prefix (`/Login`, `/Exams`, `/UploadUrl`, `/SubmitScore`, ...). This contract follows that and adds no version prefix. API-wide versioning, if any, belongs to the general API contracts (task 6.1, Sprint 2).
- **JSON field casing (Contract decision):** the figures are inconsistent. Query and request fields are camelCase (`examId`, `submissionId`), while response fields are snake_case (`upload_url`, `submission_id`, `access_token`). This contract uses camelCase everywhere, so Figure 4's `upload_url` appears here as `uploadUrl`. Task 6.1 should adopt or replace this convention for the whole API.
- **Format (Contract decision):** JSON bodies in UTF-8. Timestamps are ISO 8601 UTC (`2026-10-05T14:30:00Z`). IDs are opaque UUID strings.
- **Authentication:** every request to both backend endpoints must send `Authorization: Bearer <Supabase access token>` (token use is Documented, design 2.4). The signed R2 URL carries no user identity and must not receive the bearer token.
- **Request ID (Contract decision):** every response includes an `X-Request-Id` header, which is also echoed in error bodies, for log correlation.

### Error envelope (Contract decision)

All non-2xx responses from the backend use one shape:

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

The design requires the backend to check login and role (Documented, design 2.3). The specific checks and status codes below are a Contract decision. They are enforced by the backend auth middleware (task 4.5) before any endpoint logic runs.

Where the data comes from (Documented): the role is read from the Supabase access token (design Table 2; section 2.12 step 1; task 4.5). Enrollment is checked against the users, courses, and enrollment tables from task 4.3 (design 2.5). How the role gets into the token is task 4.2/4.3's design, not this contract's.

| Check | Failure |
| --- | --- |
| Bearer token present | `401 unauthenticated` |
| Token signature valid, not expired | `401 token_invalid` / `401 token_expired` |
| Caller role is `student` | `403 forbidden_role` |
| Student is enrolled in the exam's course | `403 not_enrolled` |
| (Completion) Upload belongs to the caller | `404 upload_not_found` (not 403, so upload IDs cannot be probed) |

Instructors, TAs, and admins cannot request upload URLs under this contract. Instructor uploads (for example `POST /UploadAssignment` attachments) are out of scope.

## 6. `POST /UploadUrl`

Handled by the Assignment Service, which gets the signed URL from the Media Service (Documented). This contract adds a reserved upload slot (pending record, D3) and a presigned R2 `PUT` (D1), and recommends `POST` instead of the documented `GET`, pending team confirmation (D7, Q3).

### Request body

`examId` is Documented (Figure 4). The other fields are Contract decisions.

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `examId` | UUID | yes | Exam must exist, be published, and accept submissions now. |
| `kind` | enum | yes | `video` or `report` (D5). |
| `contentType` | string | yes | `video`: `video/webm` or `video/mp4`. `report`: `application/pdf`. |
| `sizeBytes` | integer | yes | From `1` to the kind's maximum (see limits). The declared size is checked again at completion. |
| `questionId` | UUID | no | If given, must belong to `examId`. Omit it for a whole-exam recording. Whether recordings are per exam or per question is Open (Q1). |

Example:

```http
POST /UploadUrl
Authorization: Bearer eyJ...
Content-Type: application/json

{ "examId": "6c1e...", "kind": "video", "contentType": "video/webm", "sizeBytes": 184320000 }
```

### Server behavior

1. Run the auth checks (section 5).
2. Assignment Service: validate the parameters and exam state.
3. Media Service: enforce the pending-upload limit (section 9).
4. Media Service: create a pending upload record with `uploadId`, caller, exam, question, kind, declared type and size, object key, `expiresAt`, and `status = pending` (D3).
5. Generate the object key server-side. Clients never choose keys. Proposed shape: `uploads/{examId}/{studentUserId}/{uploadId}.{ext}`, using opaque IDs only (no names or emails).
6. Media Service: presign an R2 `PUT` with `Content-Type` in the signed headers, so R2 rejects a different type.

Each call creates a new pending record, so a client should not repeat it blindly; an unused record expires on its own (section 9). The response must be `Cache-Control: no-store`.

### `200 OK`

```json
{
  "uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e",
  "method": "PUT",
  "uploadUrl": "https://<account>.r2.cloudflarestorage.com/<bucket>/uploads/...?X-Amz-Signature=...",
  "requiredHeaders": {
    "Content-Type": "video/webm"
  },
  "maxSizeBytes": 524288000,
  "expiresAt": "2026-10-05T15:00:00Z"
}
```

- The client must send exactly `requiredHeaders` with the `PUT`, and no `Authorization` header.
- `uploadUrl` is a secret for its lifetime. Do not log it or store it beyond the upload attempt.

### Errors

| Status | `code` | `retryable` | When |
| --- | --- | --- | --- |
| 400 | `invalid_request` | no | Missing or malformed parameter; `details.field` names it. |
| 400 | `unsupported_content_type` | no | `contentType` not allowed for `kind`. |
| 401 | `unauthenticated` / `token_invalid` / `token_expired` | no | See section 5. |
| 403 | `forbidden_role` / `not_enrolled` | no | See section 5. |
| 404 | `exam_not_found` | no | Unknown exam, unpublished exam, or `questionId` not in exam. |
| 409 | `exam_closed` | no | Outside the exam's submission window. |
| 409 | `submission_finalized` | no | The student's submission for this exam is final (under MVP assumption A1, after Submit; section 8). |
| 413 | `file_too_large` | no | `sizeBytes` is over the kind's limit; `details.maxSizeBytes` is included. |
| 429 | `too_many_pending_uploads` | yes | Pending-upload limit reached; `Retry-After` header is set. |
| 503 | `storage_unavailable` | yes | Presigning or record creation failed. |

## 7. Direct upload to R2

This is the step Figure 4 labels `POST /UploadVideo`. It uses `PUT` (D1).

```http
PUT <uploadUrl>
Content-Type: video/webm

<file bytes>
```

This request goes to R2, not the backend, so R2 produces the response (not the error envelope above).

| R2 result | Meaning | Client action |
| --- | --- | --- |
| `200` | Object stored | Call the completion endpoint. |
| `403` (signature/expired) | URL expired, or headers differ from `requiredHeaders` | Request a new URL with `POST /UploadUrl`. |
| Network error / `5xx` | Transient failure | Retry the same URL with backoff while still before `expiresAt` (section 9). |

The MVP uses a single `PUT`; R2's single-request limit is well above our file limits. Multipart or resumable upload is out of scope.

## 8. Completion: `POST /UploadMedia` (working name)

This is the browser's signal that the direct upload finished (D2). The Media Service verifies the object, and only then links it to the student's submission.

### Upload stages

| Stage | Meaning | Set by |
| --- | --- | --- |
| Stored object | Bytes exist in R2. Not trusted and not linked to any submission. | R2 `PUT` |
| Verified upload | The backend has checked the object against its pending record. It is linked to the student's submission for the exam as the **active** upload for its kind/question and can be replaced by a newer verified upload. | This endpoint |
| Final submission | The submission is final and ready for grading. | For the MVP, the student's Submit action makes it final and locked (**MVP assumption A1**). The Submit endpoint is **not defined by this contract** and has no owner (ownership gap G1). |

Figure 4 records the submission as soon as the upload completes. Design 5.3 and Figure 10 add a Submit step, with re-recording available before final submission (Documented). This contract reads Figure 4's metadata insert as creating or updating the student's submission row, not finalizing it. Whether Submit locks the submission is not documented; locking at Submit is MVP assumption A1. The `submission_finalized` errors apply once the submission is final.

### Transcription timing (MVP assumption A2, A3)

This endpoint does **not** enqueue transcription. Under A1, transcription is enqueued right after Submit, as one job for that submission's active verified video, without waiting for the due date. This follows from A1 and is consistent with the documented facts; the documents do not state it directly:

- Table 2: "one transcription job per submission" (Documented).
- Section 2.12 puts "Submit answer" before "Transcribe" (Documented).
- Design 5.3 allows re-recording before final submission (Documented), so enqueuing at every verified upload could transcribe recordings that are later replaced.
- Design 2.7 says the job is placed "after a video is uploaded"; A2 reads this as after the submitted video is final.

The enqueue step belongs to the Submit endpoint (ownership gap G1). Retries and the error status follow design 2.7, and the worker should process a duplicate delivery of the same job without creating a second transcript.

### Room for later attempt settings

Configurable or multiple attempts are deferred to team discussion and are not designed here. These endpoints do not depend on a single Submit: completion only verifies an upload and marks it active on the student's submission. A1 appears in this contract only through the `submission_finalized` errors. If the team later adds attempt settings, the Submit endpoint and the meaning of "final" would change; the request and response shapes here would not need to.

### Request

```http
POST /UploadMedia
Authorization: Bearer eyJ...
Content-Type: application/json

{ "uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e" }
```

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `uploadId` | UUID | yes | Returned by `POST /UploadUrl` to this caller. |

The client does not send size, type, or key. The backend reads those from its own record and from R2.

### Server verification (Contract decision)

1. Run the auth checks and load the upload record owned by the caller.
2. If it is already `verified`, return the stored result (idempotent; see below).
3. If it is `failed` or `expired`, reject it (`409` / `410`).
4. `HEAD` the object in R2 using the stored key:
   - the object must exist, else `422 object_missing` (the upload stays `pending` so the client can finish or retry the `PUT`);
   - size must be `> 0`, `<= maxSizeBytes`, and equal to the declared `sizeBytes`, else `422 object_size_mismatch`;
   - the stored `Content-Type` must equal the declared type, else `422 object_type_mismatch`.
5. Recommended: read the first bytes (ranged `GET`) and confirm the file signature matches the type (WebM/EBML, MP4 `ftyp`, PDF `%PDF-`). A mismatch is `422 object_type_mismatch`.
6. Mark the upload `verified`, record `verifiedAt`, and link it to the student's submission for the exam, creating the submission row if needed. This corresponds to Figure 4's metadata insert. A newer verified upload of the same `kind` for the same exam and question becomes the active one, and the older one is marked `superseded`.
7. Do not enqueue transcription (see "Transcription timing" above).

Size and type failures in steps 4 and 5 are permanent: the upload is marked `failed`, the object is scheduled for deletion, and the student must request a new URL.

### `200 OK`

```json
{
  "uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e",
  "submissionId": "a41d9e0b-7f3c-4a9a-b3a2-1c7e5f0d9b11",
  "kind": "video",
  "status": "verified",
  "sizeBytes": 184320000,
  "contentType": "video/webm",
  "verifiedAt": "2026-10-05T14:41:12Z"
}
```

Transcription states (`queued`, `processing`, `ready_for_grading`, `error`) start after final submission and are read through submission endpoints, not this one.

### Idempotency (Contract decision)

The completion call is safe to repeat for the same `uploadId`:

- Already `verified`: return the same `200` body without re-checking R2 or changing which upload is active.

### Errors

| Status | `code` | `retryable` | When |
| --- | --- | --- | --- |
| 400 | `invalid_request` | no | Missing or malformed `uploadId`. |
| 401 | `unauthenticated` / `token_invalid` / `token_expired` | no | See section 5. |
| 403 | `forbidden_role` / `not_enrolled` | no | See section 5. |
| 404 | `upload_not_found` | no | Unknown ID, or owned by another user. |
| 409 | `upload_failed` | no | Upload already failed verification; request a new URL. |
| 409 | `submission_finalized` | no | The submission became final after the URL was issued (under A1, the student submitted). |
| 410 | `upload_expired` | no | Completion window closed; the record and object are cleaned up. |
| 422 | `object_missing` | yes | No object in R2 yet (`PUT` not finished or failed). |
| 422 | `object_size_mismatch` | no | Empty, too large, or different from the declared size. |
| 422 | `object_type_mismatch` | no | Stored type or file signature differs from the declared type. |
| 503 | `storage_unavailable` | yes | The R2 check failed. |

## 9. Failed uploads, retries, and expiration (Contract decision)

The design documents say links are "short-lived" (design 2.6) but give no values. Everything in this section is a Contract decision.

### Timers (proposed, configurable defaults)

These are server settings, not documented requirements. Exact values can change without changing the API; clients read `expiresAt` from the response instead of assuming a value.

| Setting | Proposed default | Reason |
| --- | --- | --- |
| Signed URL lifetime | 30 minutes | Covers a 500 MB file on a slow (~3 Mbps) connection. R2 checks the signature when the `PUT` starts, so an upload that has already started may finish after expiry. |
| Completion window | A grace period after `expiresAt`; exact length TBD (for example, 24 hours) | Allows completion after a crash, reload, or lost response. |
| Cleanup of unverified uploads | After the completion window | Unverified records become `expired`, and any stored object is deleted. |
| Cleanup of failed uploads | Next cleanup run | The object is deleted once verification fails; the record is kept as `failed`. |
| Cleanup of superseded uploads | After a short grace period; exact length TBD | The object is deleted; the record is kept as `superseded`. Only the active upload can become part of the final submission, and nothing restores an older take. The grace period covers a replacement that is still being previewed. |

Retention of **final** submitted recordings and reports is a product and privacy policy decision outside this contract. This contract never deletes an active or final upload.

### Upload record states

```text
pending --(completion passes)--> verified --(newer verified upload)--> superseded  (object deleted after grace period)
   |
   |--(verification size/type fails)--> failed      (object deleted)
   '--(completion window ends)--------> expired     (object deleted)
```

### Client retry rules

| Situation | Client behavior |
| --- | --- |
| `PUT` network error or R2 `5xx` | Retry the same URL up to 3 times with exponential backoff (1 s, 2 s, 4 s) while still before `expiresAt`. |
| `PUT` returns `403`, or the URL has expired | Call `POST /UploadUrl` again. The old record expires on its own. |
| Completion response lost, or `5xx` | Retry with the same `uploadId`; completion is idempotent. |
| `422 object_missing` | Finish or retry the `PUT`, then call completion again. |
| `422` size/type mismatch, `409 upload_failed`, `410 upload_expired` | Do not retry; start over with `POST /UploadUrl`. |
| `429 too_many_pending_uploads` | Wait for `Retry-After`, or finish or abandon existing uploads. |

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
- Mock exams are 5 to 10 minutes (task 5.1). 500 MB for 10 minutes allows an average of about 6.7 Mbps, well above typical browser recording rates. Even if one recording holds a whole exam (Q1), it covers a much longer exam at typical rates.
- These are engineering limits, not product rules. Re-check them against the task 5.1 recordings once those exist; changing a number does not change the API shape.

## 10. Security notes

- The R2 bucket stays private. Only presigned URLs grant write access, and only to one server-chosen key.
- Presigning credentials (the R2 S3 API access key) exist only as Worker secrets and are never sent to the browser.
- Uploaded files are student education records. Do not log object keys together with student identity, signed URLs, or file contents.
- Verification must use the backend's stored record, never a client-reported size, type, or key.
- Viewing links for graders and students are separate short-lived `GET` URLs (design 2.6; not part of this contract).

## 11. Dependencies on other tasks (not implemented here)

| Dependency | Owner / task | What this contract assumes |
| --- | --- | --- |
| Backend app on Workers | Wei-Ju Li / 1.3 | The backend hosts both endpoints. The Sprint 1 plan specifies FastAPI on Cloudflare Python Workers (design 4.1 and Figure 1 say Flask). Presigning must work in that runtime (boto3 may not; a small SigV4 signer may be needed). This is an implementation check for task 1.3 (V1), not yet done. |
| Private R2 bucket | Cheng-Shun Chuang / 1.11 | Infrastructure requirements for this contract: the bucket stays private; a CORS rule allows `PUT` with `Content-Type` from the Pages origin; and S3 API credentials for presigning are stored only as Worker secrets. Not configured by this task. |
| Roles | Anil Kommineni / 4.2 | A `student` role exists and is carried in the Supabase access token (design Table 2). |
| Users, courses, enrollment tables | Anil Kommineni / 4.3 | Enrollment can be checked for an exam's course. |
| Auth middleware | Rahil Desai / 4.5 | Produces the `401`/`403` behavior in section 5. |
| Exams, submissions, upload-attempt state | Anil Kommineni / 3.1 (ER diagram) | Exams (with a submission window) and submissions. The backend also needs **persistent state for each upload attempt** with the fields in section 6 (pending, verified, failed, expired, superseded). This contract does not require a separate `uploads` table; how that state is stored is task 3.1's call (coordination item C1). Design 2.5 describes one submission row holding the video location. Names here are illustrative, not a schema. |
| Submit ("submit the exam") endpoint | **Not assigned (ownership gap G1)** | Under MVP assumptions A1–A2, it makes the submission final and locked and enqueues one transcription job for it (section 8). |
| Transcription queue and worker | Not assigned in Sprint 1 | A queue accepts one job per submission and handles a duplicate delivery without creating a second transcript. |
| Wider API contracts | Anil Kommineni / 6.1 (Sprint 2) | The error envelope and conventions here should be aligned with, or adopted by, the general contracts. |

## 12. Open questions and follow-ups

### Product and design questions (team decision)

1. **One recording per exam or per question.** Figure 10 shows one question at a time with its own recording controls, while design 2.5 stores one video location per submission, Table 2 has one transcription job per submission, and task 5.1 mock exams are single 5–10 minute recordings. This contract accepts an optional `questionId`, so either answer fits the API, but it changes the schema (3.1), the frontend flow, and transcription.
2. **Configurable or multiple attempts (deferred).** Whether instructors can allow resubmission or select attempts. The team will discuss this later; until then, MVP assumptions A1–A3 apply.
3. **`GET` → `POST` for `/UploadUrl`.** Recommended (D7), but the design and task title name `GET`, so the team should confirm.

### Coordination items

- **C1. Upload-attempt state storage (task 3.1, Anil Kommineni).** The backend needs persistent state per upload attempt (section 11). This contract does not require a separate table; task 3.1 decides how the state is stored.

### Ownership gaps

- **G1. Submit endpoint.** Under A1–A2, the Submit endpoint makes the submission final and enqueues transcription, but no document defines it and no Sprint task owns it.

### Implementation checks (not team decisions)

- **V1. R2 presigning in the backend runtime (task 1.3).** Confirm the FastAPI app on Cloudflare Python Workers can presign R2 `PUT` URLs, with boto3 or a small SigV4 signer.
- **V2. Limits and timers.** Re-check the proposed defaults in section 9 against the task 5.1 recordings.

### Settled in the 2026-09-29 revisions

| Earlier open question | Result | Basis |
| --- | --- | --- |
| Completion endpoint name | `POST /UploadMedia` as a working name | Contract decision. No document names a completion endpoint; `/UploadVideo` is Figure 4's label for the browser-to-R2 upload. |
| JSON casing | camelCase | Contract decision (section 4); task 6.1 may adopt it API-wide. |
| Version prefix | None | Documented paths have no prefix (section 4); versioning is left to task 6.1. |
| When a submission becomes final | At Submit, locked | **MVP assumption A1**, pending the attempts discussion (Q2). Not documented. |
| When transcription is enqueued | Right after Submit, one job per submission; no waiting for the due date | **MVP assumptions A2–A3**, following from A1 and consistent with design Table 2, 2.12, and 5.3. |
| Size and type limits | Section 9 proposed defaults; no `video/quicktime` | Contract decision; configurable (V2). |
| Cleanup of temporary uploads | Failed, expired, and superseded objects are deleted after configurable periods (section 9) | Contract decision. Retention of final recordings is outside this contract. |
| R2 event notifications | Not used; possible future safety net | Contract decision D2. |
| Where role and enrollment come from | Role from the Supabase token; enrollment from task 4.3 tables | Documented: design Table 2, 2.5, 2.12; tasks 4.3, 4.5 (section 5). |
