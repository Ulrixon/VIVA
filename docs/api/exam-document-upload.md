# Task 6.3 — instructor exam documents

Implemented on `feat/exam-document-upload`, based on `main` `e722ef8` (2026-10-12). This is **not** the student recording/report upload contract. The user approved delivery of a reusable control and backend route, with Exam Builder integration pending because no builder or exam CRUD API is published yet.

## Dependencies and ownership

- **Anil — exam schema/API/Builder:** reuse the existing `public.exams` and `public.exam_documents` schema; do not add submission fields or duplicate attachment tables. Exams use positive PostgreSQL BIGINT IDs, not UUIDs. Mount the control only after a real exam is saved. Confirm this new route's naming/response convention with task 6.1 before wider API adoption; the proposed student-upload contract has different conventions.
- **Rahil — R2 configuration:** reuse private Standard bucket `viva-dev-reports`, with the `EXAM_DOCUMENTS_BUCKET` binding in `backend/wrangler.jsonc`. On 2026-10-12, read-only checks confirmed this bucket exists with its managed public domain disabled, and the hosted `exams`, `exam_documents`, and `enrollments` tables exist. No new bucket, paid tier, public access, or Queue is needed. Wrangler owns the application binding; no Terraform apply was performed. The broader student-upload/presigning task remains separate.
- **Deployment maintainer:** configure backend-only `SUPABASE_SECRET_KEY` (preferred) or legacy `SUPABASE_SERVICE_ROLE_KEY`. The schema enables RLS on `exam_documents` without client write policies; the backend follows its existing trusted-service-key design and performs explicit authorization. `Supabase_Key` in the root `.env` is a Management API PAT, **not** this runtime key. `viva_native_probe` is not an application DB login.

The dependency inspection is not teammate sign-off. Coordinate the builder integration/API naming with Anil and the binding/prefix ownership with Rahil; no external messages were sent by this implementation.

For local Worker development, copy `backend/.dev.vars.example` to Git-ignored `backend/.dev.vars` and fill the key securely. Set the hosted value using your secret manager/interactive `uv run pywrangler secret put SUPABASE_SECRET_KEY`; never put it in Wrangler `vars`, frontend `VITE_*`, command history, GitHub PR text, or logs. An existing public project URL/publishable key verifies the caller; neither is the privileged database credential. The upload path uses Supabase's HTTP Data API, not a native Postgres password.

**Hosted credential setup, 2026-10-12:** at the user's explicit request, a dedicated Supabase secret key named `viva_dev_api` was created with the `service_role` template and securely installed as `SUPABASE_SECRET_KEY` on the existing `viva-dev-api` Worker. A zero-row Data API read returned 200; secret-name read-back succeeded; live health remained 200 with unchanged backend version `9f1f1a5`. The key value was not printed, written locally, committed, or exposed to the frontend. This privileged access bypasses RLS, so route authorization remains mandatory. This secret-only configuration change did not deploy this branch's code or R2 binding, or create accounts/exams/documents.

## Frontend control

`frontend/src/components/ExamDocumentUpload.tsx` is a React component, matching the existing React/TypeScript frontend (not a Python UI). `src/lib/examDocuments.ts` holds its testable request/validation helpers.

```tsx
import ExamDocumentUpload from './components/ExamDocumentUpload'

// Inside Anil's Builder, after saving the exam; IDs remain decimal strings.
<ExamDocumentUpload
  key={exam.id}
  examId={exam.id}
  onUploaded={(attachment) => addAttachmentToBuilder(attachment)}
/>
```

Set `VITE_API_BASE_URL` to the backend URL (production: `https://viva-dev-api.cchengshun.workers.dev`; local: `http://localhost:8787`). It is public configuration, not a credential. The component obtains the current Supabase session token and sends the file **only to the backend**. It has no R2 credentials or public storage URL. Unsaved exams disable the control; pending, success, and error states are accessible. Keep `key={exam.id}` when changing the saved exam so transient state is reset. The control is intentionally not mounted in the unrelated signed-in dashboard and does not fabricate an Exam Builder.

## Request and response

`POST /exams/{exam_id}/documents` uploads **one raw PDF body**, not multipart/form-data. Raw bytes allow the server to count the actual streamed body and reject oversized input before any storage write, without a multipart spool/temp-file dependency in Workers.

```http
POST /exams/42/documents
Authorization: Bearer <current Supabase access token>
Content-Type: application/pdf
X-Filename: Exam%20instructions.pdf

<PDF bytes>
```

The server accepts no caller-supplied bucket, object key, role, uploader, or declared JSON size. `X-Filename` is a percent-encoded UTF-8 basename, up to 255 decoded characters; path separators, control characters, invalid encoding, and non-`.pdf` extensions are rejected. Filenames never form the object key.

`201 Created`, with `Cache-Control: no-store`:

```json
{
  "id": "9",
  "exam_id": "42",
  "r2_object_key": "courses/3/exams/42/documents/<server-uuid>.pdf",
  "file_name": "Exam instructions.pdf",
  "content_type": "application/pdf",
  "size_bytes": 1234
}
```

IDs are decimal strings in the response to avoid JavaScript BIGINT precision loss. The object key identifies a private object; it is not a download URL. Listing/download/delete flows remain separate work for the exam API. Errors use the backend's existing FastAPI `{"detail":"..."}` shape; the general API error convention remains Anil's coordination item.

## Authorization and validation

1. `current_user` asks Supabase Auth to validate the token; no decoded-but-unverified role or browser-supplied identity is trusted.
2. The actor must have an active `public.users` profile and `enrollments.course_role = instructor` in the exam's course. This follows `docs/Roles and Permissions.pdf`: a co-instructor is allowed regardless of `exams.created_by`. An account-level instructor/admin role alone grants no course access; a TA/student enrollment is denied. Admins can act here only when also enrolled as course instructors.
3. Require `application/pdf`, a safe PDF filename, and a body from 1 byte through **10 MiB**. Check both the optional `Content-Length` hint and the actual streamed byte count; missing/lying headers cannot bypass the limit. Compressed HTTP request bodies are rejected.
4. Check the PDF header and parse with pure-Python `pypdf` in strict mode. Reject malformed/truncated, encrypted, empty, or over-1000-page documents. No page rendering, text extraction, or antivirus/sanitization is performed. Byte/page caps reduce resource exposure but do not guarantee a CPU/memory bound for hostile PDFs.
5. Generate a new UUID key under the isolated course/exam/documents prefix and await R2 `put` with PDF/attachment/private metadata.
6. Recheck profile activity/course enrollment, then save metadata plus the verified actor ID in `exam_documents`.

The 10 MiB/1000-page limits are implementation defaults, not a newly confirmed product rule. Anil/Rahil should review them against expected documents and cost limits; update client and server together if the byte cap changes. In the October 13 settings-branch integration, one shared CORS layer retains production/local Vite origins on port 5173 and permits only numbered `pr-N.viva-dev.pages.dev` preview origins, with GET/PUT/POST and `Authorization`, `Content-Type`, `X-Filename`. This code must reach the deployed backend before real preview requests can use it; it does not publish R2 or allow arbitrary origins.

| Result | HTTP | Side effects |
| --- | --- | --- |
| Missing/invalid session or inactive profile | 401 | No R2 write or attachment insert |
| Wrong course role or course access | 403 | No write; if membership changes after `put`, delete that new object |
| Exam absent | 404 | No write |
| Unsafe filename, empty body, invalid length | 400 | No write |
| Too many bytes | 413 | No write |
| Wrong type, malformed/encrypted/unsupported PDF | 415 | No write |
| Invalid exam ID | 422 | No write |
| Storage failure or explicit database rejection | 503 | No confirmed attachment; compensate by deleting only the new UUID object |
| Database write may have committed but its response was lost/invalid, timed out, or returned a server/gateway error | 409 | Preserve the object so a potentially committed row is not broken; reconcile before retrying |

R2 and Postgres are not one atomic transaction. Validation rejects create no object/row. Explicit database 4xx rejections (except timeout 408) trigger compensation. A lost/invalid response, HTTP 5xx/408, or an unexpected success/redirect status is uncertain and preserves the object. Cleanup failure or a process crash can still leave an orphan; an ambiguous outcome must not be described as a confirmed rejection. Logs contain only fixed failure messages, never keys, filenames, tokens, or database error bodies. There is no automatic retry, reconciliation job, total-spend cap, or per-account upload quota in this task.

## Verification and release gate

From `backend/`, run `uv sync --locked` and `uv run pytest`. From `frontend/`, run `npm ci`, `npm test`, `npm run lint`, and `npm run build` using Node 22+.

Tests cover real route auth integration with mocked Auth/PostgREST, active/profile/course authorization, actual size limits and forged PDFs, private-object/metadata success, confirmed-failure cleanup, membership revocation, and preserving a potentially committed attachment after an uncertain write. Frontend tests cover request headers/body, BIGINT IDs, early rejection, safe errors, and initial accessible rendering. Mocked tests alone are **not** proof of a hosted Postgres/R2 upload.

Verified on 2026-10-12: **175 backend tests** passed after final database-gateway-outcome regressions (one existing Starlette/httpx deprecation warning), **44 frontend tests**, lint, build, and `uv lock --check` passed. The deploy dry run compiled the Python Worker and its R2 binding without uploading. Under local `pywrangler dev`, the production route returned health 200 and unauthenticated upload 401. A secret-free scratch Worker using the production upload/storage modules plus synthetic Auth/database replacements exercised real local R2: a 429-byte one-page PDF returned 201, its read-back SHA-256 and PDF metadata matched, validation/auth/size failures created no new objects or fixture rows, and a simulated database rejection returned 503 and removed only the new object. The scratch reader initially needed the current SDK's memoryview conversion; no production route/helper change was needed. Database rows in that runtime check were **fixtures, not PostgreSQL**. Docker/real local Postgres testing was unavailable because Docker Desktop's WSL integration is disabled.

Before marking task 6.3 fully accepted:

1. Anil supplies the saved-exam Builder integration and the agreed exam API convention.
2. The DB secret is configured; a maintainer still approves deployment plus a synthetic saved exam/instructor fixture. The existing main deployment workflow deploys backend changes on merge. Green CI and the `/health` version check alone do not exercise an authenticated PDF upload. Do not merge or overwrite the shared Worker merely to obtain a test report.
3. Upload a small synthetic PDF via the authenticated route; confirm the exact private R2 object bytes and matching `exam_documents` row/exam ID/uploader.
4. Exercise unauthenticated, cross-course/TA, invalid-PDF, and oversized requests; verify neither a new attachment row nor a new object exists for each rejection.

PR #19 merged into main as `a73bffd` on 2026-10-13. Main's deployment workflow can release that upload code automatically; this PR #20 conflict-resolution work performs no independent Worker release, hosted account creation, schema migration, Terraform apply, or object upload, and does not reverify hosted acceptance. Do not claim task completion from a local fixture, health response, or green checks alone. Both real Builder integrations are pending. The task-6.7 Pages review preview uses mock data only; no actual upload is attempted. Real preview uploads require a mounted control, an authorized instructor/saved exam, and a deployed backend with the combined numbered-PR CORS policy.

Cloudflare documents [R2 bindings and `put`/`delete`](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) and [Python/JavaScript conversion](https://developers.cloudflare.com/workers/languages/python/ffi/). The helper converts Python bytes to a binary JS buffer and metadata to plain JS objects; no S3 credentials are required for a Worker binding.
