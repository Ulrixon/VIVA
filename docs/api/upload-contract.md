# Upload API Contract: `GET /UploadUrl` and upload completion

Sprint 1 task 9.2 (owner: Rahil Desai). Status: **proposed contract for team review**. Nothing in this document is implemented yet.

This contract covers how a student gets a short-lived signed URL, uploads a file directly to Cloudflare R2, and tells the backend the upload is finished so the backend can verify it. It does not cover final exam submission, transcription, playback links, or grading.

The completion endpoint's name is **not decided** (see section 12). This document uses `POST /UploadMedia` as a provisional working name only.

## 1. Sources and provenance

Sources checked: `docs/VIVA_Design_doc.pdf` (sections 2.3, 2.5, 2.6, 2.7, 2.12; Figure 1 on page 10; Figures 2–7 on pages 11–13, especially Figure 4 "Student Submission Flow" on page 12), `docs/Capstone Project Proposal.pdf` ("Student submission" flow), and `docs/VIVA_Project_Plan_Sprint 1.pdf` (task 9.2).

Each behavior in this contract falls into one of three groups:

| Group | Meaning |
| --- | --- |
| **Documented** | Required or shown by the project documents above. |
| **Contract decision** | Added by this contract on purpose. The design documents do not specify it; the reason is given here. Open for team review. |
| **Open** | Still needs a team decision (section 12). |

### What the documents specify (Documented)

- The backend creates a short-lived, secure upload link, and the browser uploads straight to R2 so the file does not pass through the backend (design 2.6; Figure 4).
- `GET /UploadUrl?examId=...` is handled by the Assignment Service (design 2.3; Figure 4).
- The Media Service generates the signed R2 upload URL at the Assignment Service's request (Figure 4).
- After the upload, the Media Service builds metadata and inserts it into Postgres (student, exam, R2 key), and the student sees a confirmation (Figure 4). Only the video's location and details are stored in Postgres (design 2.6).
- The backend checks that the user is logged in, has the right role, and sent valid input (design 2.3, 2.4).
- After a video is uploaded, the backend places a transcription job on a Cloudflare Queue (design 2.7).
- R2 stores both videos and PDF files; Table 2 says "uploaded written reports" (Figure 1; design Table 2).
- Cloudflare Queues hold "one transcription job per submission" (design Table 2).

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
| Client-facing `GET /UploadUrl` | Assignment Service | Documented (design 2.3; Figure 4) |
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
| D2 | R2 notifies the Media Service that the upload is complete | The browser calls a backend completion endpoint, and the backend verifies the object in R2 | Per Cloudflare's docs (checked 2026-09-29), R2 event notifications are delivered to a Cloudflare Queue for a consumer Worker, not directly to an HTTP service. No queue consumer exists yet, and none is assigned in Sprint 1. Figure 4 also shows a `200 OK` confirmation reaching the frontend; a browser completion request is what carries that response. The backend still never trusts the browser's claim: it checks the object itself (section 8). Notification latency and delivery guarantees were **not verified**; adding notifications later as a safety net is open (Q7). |
| D3 | The upload record is first written at completion ("INSERT metadata") | A pending upload record is created when the URL is issued | Verification needs a server-side expectation (owner, server-chosen key, declared type and size, expiry) so the backend never relies on a key or size reported by the client. The pending record also makes expiry, cleanup of abandoned objects, and the pending-upload limit possible. Figure 4's metadata insert still happens: completion fills in the verified details and links the upload to the submission. |
| D4 | A successful upload means "Submission recorded" | Stages are separated: stored object → verified upload → final submission (section 8) | Allows re-recording, rejects bad files before they count, and avoids treating an unverified object as a submission. When an upload becomes final is **Open** (Q3). |
| D5 | Video only | Video and PDF report uploads use the same flow (`kind`) | R2 stores PDFs (Figure 1), and students attach written reports (design 2.2, 2.5). The documents do not show a report-upload flow, so reusing this one is a contract decision. |
| D6 | Success path only | Adds failure handling, retries, expiry, idempotency, limits, and error codes | Required by task 9.2 ("including failed uploads"). All of it is a contract decision. |

## 3. Flow overview

```text
Browser            Assignment Svc          Media Svc                R2           Postgres      Queue
  | GET /UploadUrl ----->|                      |                     |               |             |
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
  |                                             | enqueue (video only) ------------------------------>|
  |<-- 200 verified ----------------------------|                     |               |             |
```

The client's `PUT` success is never trusted on its own. The backend marks an upload usable only after inspecting the stored object itself.

## 4. Conventions

- **Paths (Documented):** the design documents consistently use PascalCase paths with no prefix (`/Login`, `/Exams`, `/UploadUrl`, `/SubmitScore`, ...). This contract follows that. Versioning (for example `/v1`) is Open (Q2).
- **JSON field casing (Contract decision, Open Q2):** the figures are inconsistent. Query and request fields are camelCase (`examId`, `submissionId`), while response fields are snake_case (`upload_url`, `submission_id`, `access_token`). This contract proposes camelCase everywhere, so Figure 4's `upload_url` appears here as `uploadUrl`. This is a proposal, not settled architecture.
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

| Check | Failure |
| --- | --- |
| Bearer token present | `401 unauthenticated` |
| Token signature valid, not expired | `401 token_invalid` / `401 token_expired` |
| Caller role is `student` | `403 forbidden_role` |
| Student is enrolled in the exam's course | `403 not_enrolled` |
| (Completion) Upload belongs to the caller | `404 upload_not_found` (not 403, so upload IDs cannot be probed) |

Instructors, TAs, and admins cannot request upload URLs under this contract. Instructor uploads (for example `POST /UploadAssignment` attachments) are out of scope.

## 6. `GET /UploadUrl`

Handled by the Assignment Service, which gets the signed URL from the Media Service (Documented). This contract adds a reserved upload slot (pending record, D3) and a presigned R2 `PUT` (D1).

### Query parameters

`examId` is Documented (Figure 4). The other parameters are Contract decisions.

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `examId` | UUID | yes | Exam must exist, be published, and accept submissions now. |
| `kind` | enum | yes | `video` or `report` (D5). |
| `contentType` | string | yes | `video`: `video/webm` or `video/mp4`. `report`: `application/pdf`. |
| `sizeBytes` | integer | yes | From `1` to the kind's maximum (see limits). The declared size is checked again at completion. |
| `questionId` | UUID | no | If given, must belong to `examId`. Omit it for a whole-exam recording. |

Example:

```http
GET /UploadUrl?examId=6c1e...&kind=video&contentType=video%2Fwebm&sizeBytes=184320000
Authorization: Bearer eyJ...
```

### Server behavior

1. Run the auth checks (section 5).
2. Assignment Service: validate the parameters and exam state.
3. Media Service: enforce the pending-upload limit (section 9).
4. Media Service: create a pending upload record with `uploadId`, caller, exam, question, kind, declared type and size, object key, `expiresAt`, and `status = pending` (D3).
5. Generate the object key server-side. Clients never choose keys. Proposed shape: `uploads/{examId}/{studentUserId}/{uploadId}.{ext}`, using opaque IDs only (no names or emails).
6. Media Service: presign an R2 `PUT` with `Content-Type` in the signed headers, so R2 rejects a different type.

This `GET` creates server state (the pending record), which departs from strict HTTP `GET` semantics. It is kept because the design names the endpoint `GET /UploadUrl`; whether to change it to `POST` is Open (Q2). The response must be `Cache-Control: no-store`.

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
| 409 | `submission_finalized` | no | The student has already finalized this exam (section 8). |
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
| `403` (signature/expired) | URL expired, or headers differ from `requiredHeaders` | Request a new URL with `GET /UploadUrl`. |
| Network error / `5xx` | Transient failure | Retry the same URL with backoff while still before `expiresAt` (section 9). |

The MVP uses a single `PUT`; R2's single-request limit is well above our file limits. Multipart or resumable upload is out of scope.

## 8. Completion: `POST /UploadMedia` (working name)

This is the browser's signal that the direct upload finished (D2). The Media Service verifies the object, and only then links it to the student's submission.

### Upload stages

| Stage | Meaning | Set by |
| --- | --- | --- |
| Stored object | Bytes exist in R2. Not trusted and not linked to any submission. | R2 `PUT` |
| Verified upload | The backend has checked the object against its pending record. It is linked to the student's submission for the exam as the **active** upload for its kind/question and can be replaced by a newer verified upload. | This endpoint |
| Final submission | The student's submission is locked and ready for grading. | **Not defined by this contract (Open Q3).** |

Figure 4 records the submission as soon as the upload completes. This contract links verified uploads to a submission row, but it does **not** decide when that submission becomes final. It might be an explicit "submit" action, the exam's close time, or the first verified upload (as in Figure 4). The `submission_finalized` errors apply once that team decision exists.

### Request

```http
POST /UploadMedia
Authorization: Bearer eyJ...
Content-Type: application/json

{ "uploadId": "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e" }
```

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `uploadId` | UUID | yes | Returned by `GET /UploadUrl` to this caller. |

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
7. For `kind = video`, enqueue one transcription job keyed by `uploadId`. Enqueuing after upload is Documented (design 2.7). Whether to enqueue at verification or only at final submission is Open (Q3).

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
  "verifiedAt": "2026-10-05T14:41:12Z",
  "processingStatus": "queued"
}
```

`processingStatus` is `queued` for video and `not_applicable` for reports. Later transcription states (`processing`, `ready_for_grading`, `error`) are read through submission endpoints, not this one.

### Idempotency (Contract decision)

The completion call is safe to repeat for the same `uploadId`:

- Already `verified` and enqueued: return the same `200` body and do not enqueue a second job.
- Verified, but the earlier enqueue failed: retry the enqueue, then return `200` or `503 queue_unavailable` again.
- The queue job is keyed by `uploadId`, so a duplicate delivery must not create duplicate transcripts (a worker-side requirement).

### Errors

| Status | `code` | `retryable` | When |
| --- | --- | --- | --- |
| 400 | `invalid_request` | no | Missing or malformed `uploadId`. |
| 401 | `unauthenticated` / `token_invalid` / `token_expired` | no | See section 5. |
| 403 | `forbidden_role` / `not_enrolled` | no | See section 5. |
| 404 | `upload_not_found` | no | Unknown ID, or owned by another user. |
| 409 | `upload_failed` | no | Upload already failed verification; request a new URL. |
| 409 | `submission_finalized` | no | The submission was finalized after the URL was issued. |
| 410 | `upload_expired` | no | Completion window closed; the record and object are cleaned up. |
| 422 | `object_missing` | yes | No object in R2 yet (`PUT` not finished or failed). |
| 422 | `object_size_mismatch` | no | Empty, too large, or different from the declared size. |
| 422 | `object_type_mismatch` | no | Stored type or file signature differs from the declared type. |
| 503 | `storage_unavailable` | yes | The R2 check failed. |
| 503 | `queue_unavailable` | yes | Upload verified and saved, but the transcription job was not enqueued. |

## 9. Failed uploads, retries, and expiration (Contract decision)

The design documents say links are "short-lived" (design 2.6) but give no values. Everything in this section is a Contract decision.

### Timers (proposed defaults)

| Setting | Value | Reason |
| --- | --- | --- |
| Signed URL lifetime | 30 minutes | Covers a 500 MB file on a slow (~3 Mbps) connection. R2 checks the signature when the `PUT` starts, so an upload that has already started may finish after expiry. |
| Completion window | 24 hours after `expiresAt` | Allows completion after a crash, reload, or lost response. |
| Cleanup | After the completion window | Unverified records become `expired`, and any stored object is deleted. |

### Upload record states

```text
pending --(completion passes)--> verified --(newer verified upload)--> superseded
   |
   |--(verification size/type fails)--> failed      (object deleted)
   '--(completion window ends)--------> expired     (object deleted)
```

### Client retry rules

| Situation | Client behavior |
| --- | --- |
| `PUT` network error or R2 `5xx` | Retry the same URL up to 3 times with exponential backoff (1 s, 2 s, 4 s) while still before `expiresAt`. |
| `PUT` returns `403`, or the URL has expired | Call `GET /UploadUrl` again. The old record expires on its own. |
| Completion response lost, or `5xx` | Retry with the same `uploadId`; completion is idempotent. |
| `422 object_missing` | Finish or retry the `PUT`, then call completion again. |
| `422` size/type mismatch, `409 upload_failed`, `410 upload_expired` | Do not retry; start over with `GET /UploadUrl`. |
| `429 too_many_pending_uploads` | Wait for `Retry-After`, or finish or abandon existing uploads. |

The student UI must keep the local recording until completion returns `200`, so a failed upload never loses the student's answer. Error states shown to students should map from `code` (for example "Upload link expired, retrying" or "This file isn't a supported video").

### Limits (proposed defaults)

| Limit | Value |
| --- | --- |
| Video types | `video/webm`, `video/mp4` |
| Video max size | 500 MB (524288000 bytes) |
| Report types | `application/pdf` |
| Report max size | 25 MB (26214400 bytes) |
| Pending uploads per student per exam | 3 |

These values need team confirmation against real browser recordings (the task 5.1 mock exams will give realistic sizes).

## 10. Security notes

- The R2 bucket stays private. Only presigned URLs grant write access, and only to one server-chosen key.
- Presigning credentials (the R2 S3 API access key) exist only as Worker secrets and are never sent to the browser.
- Uploaded files are student education records. Do not log object keys together with student identity, signed URLs, or file contents.
- Verification must use the backend's stored record, never a client-reported size, type, or key.
- Viewing links for graders and students are separate short-lived `GET` URLs (design 2.6; not part of this contract).

## 11. Dependencies on other tasks (not implemented here)

| Dependency | Owner / task | What this contract assumes |
| --- | --- | --- |
| Backend app on Workers | Wei-Ju Li / 1.3 | The backend hosts both endpoints. Presigning must work in the Workers Python runtime (boto3 may not; a small SigV4 signer may be needed). The design documents disagree on FastAPI versus Flask. |
| Private R2 bucket | Cheng-Shun Chuang / 1.11 | The bucket stays private. It needs a CORS rule allowing `PUT` with `Content-Type` from the Pages origin, and S3 API credentials for presigning. Not configured by this task. |
| Roles | Anil Kommineni / 4.2 | A `student` role exists and is readable from the token or profile. |
| Users, courses, enrollment tables | Anil Kommineni / 4.3 | Enrollment can be checked for an exam's course. |
| Auth middleware | Rahil Desai / 4.5 | Produces the `401`/`403` behavior in section 5. |
| Exams, submissions, upload records schema | Anil Kommineni / 3.1 (ER diagram) | Tables for exams (with a submission window), submissions, and an upload record with the fields in section 6. Names here are illustrative, not a schema. |
| Transcription queue and worker | Not assigned in Sprint 1 | A queue accepts one job per video `uploadId` and processes it idempotently. |
| Wider API contracts | Anil Kommineni / 6.1 (Sprint 2) | The error envelope and conventions here should be aligned with, or adopted by, the general contracts. |

## 12. Open questions

1. **Completion endpoint name.** No project document defines a backend completion endpoint. `/UploadMedia` is a working name suggested by Figure 1's Media Controller "Upload Media" operation; it also fits report uploads. Reusing `/UploadVideo` is not recommended, because Figure 4 uses that label for the browser-to-R2 upload.
2. **Conventions.** JSON field casing (the figures mix camelCase requests with snake_case responses), an API versioning prefix (`/v1`), and whether `GET /UploadUrl` should become `POST` because it creates a record.
3. **Verified upload versus final submission.** When does a submission become final (an explicit student action, the exam close time, or the first verified upload as in Figure 4)? Should transcription be enqueued at verification or at finalization? Design Table 2 says one job per submission, whereas this contract keys jobs per verified video upload, so re-recording could transcribe superseded videos.
4. **Upload granularity.** Whether uploads are per exam or per question.
5. **Limits.** Final size and type limits, and whether Safari's recordings need extra types (for example `video/quicktime`).
6. **Retention.** The retention and deletion policy for superseded, failed, and final recordings.
7. **R2 event notifications.** Whether to add them later (Figure 4's model, via a Queue consumer) as a safety net that reconciles uploads whose completion call never arrives. Their latency and delivery guarantees need verification first.
