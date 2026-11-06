# Task 9.4: POST /CompleteUpload (first slice) — design

Date: 2026-10-25. Branch `feat/complete-upload`, stacked on `feat/upload-url` (task 9.3, PR #36).
Contract: `docs/api/upload-contract.md` §8. This spec only says which parts of §8 are built now and how; the contract is the source for behavior.

## Why a slice

The request body is only `{ "uploadId" }`. Every check after authentication starts by loading the pending upload (§8 step 1), and saving the result needs one transaction across the pending upload and `submissions` (step 8). Both depend on schema the owner (Anil Kommineni) has not added yet:

- Dependency: C1 pending-upload storage — schema owner. Asked 2026-10-25 (task 9.3), follow-up sent 2026-10-25.
- Dependency: C2 verified metadata and report-without-video storage in `submissions` — schema owner. Asked 2026-10-25.

Guessing the C1 row shape would mean rewriting the checks once it lands, so this slice builds only what doesn't depend on it.

## Built in this slice

### 1. Route

- `POST /CompleteUpload` in `backend/src/controllers/uploads.py`, `Student` auth (same as `/UploadUrl`): the token and role are checked before the body is read.
- `read_request` takes the request model as a parameter, so both routes share the content-type check, the 4 KiB body cap, and the `400 invalid_request` mapping.
- `CompleteUploadRequest` in `backend/src/schemas/uploads.py`: `upload_id: StrictStr` (camelCase `uploadId`), non-empty. The contract says it's opaque; no UUID parsing.
- Service `complete_upload(user, body, now)` calls `repo.load_upload(upload_id)`, which raises `503 storage_unavailable` with a `shortcut:` comment naming C1, the same as `create_pending_upload`.
- `Cache-Control: no-store` is not needed: the response carries no secret.

### 2. R2 object check (§8 step 5)

- Repository `head_object(bucket, key, now)`: a HEAD request to `r2_object_url(...)`, signed with the existing `presign_url("HEAD", ...)` (short expiry), sent with httpx. It returns `(size, content_type)` on 200 and `None` on 404. Any other status, an httpx error, or missing R2 settings raise `503 storage_unavailable`. It works for both buckets through the S3 API, so no binding change is needed.
- Service `verify_object(bucket, key, expected_type, expected_size, now)`:
  - `None` → `422 object_missing`
  - size `<= 0` or `!= expected_size` → `422 object_size_mismatch` (the expected size was already capped at the kind's maximum by `/UploadUrl`)
  - `Content-Type != expected_type` (exact match, as the contract says) → `422 object_type_mismatch`
- It isn't called by the route until C1 provides the bucket, key, and expected values. It's unit-tested on its own.

## Waits for C1/C2 (not built)

Loading the upload (`upload_not_found`, `not_owner`), the exam and roster re-checks, idempotent replay for `verified`/`superseded`, `409 upload_failed`, `410 upload_expired`, the deadline check (`exam_closed`), `409 resubmission_not_allowed`, the single claim-and-link transaction, recording the verified metadata, and marking permanent failures `failed`.

## Skipped

- §8 step 6 file-signature check (ranged GET). The contract marks it "recommended". Add it if the team wants it.

## Errors

House shape `{"detail", "code"}`, as in 9.3. Open decision (carried from 9.3): upload endpoints error shape? — §4 envelope / house `{"detail","code"}` — house shape.

## Testing

TDD in `backend/tests/test_complete_upload.py`, following `test_upload_url.py`:

- Route: 401 with no token, 403 for a non-student, 400 for a wrong content type, malformed JSON, or a missing or empty `uploadId`, and 503 `storage_unavailable` for a valid request.
- `head_object` with a mocked httpx: 200 → values, 404 → `None`, 500 or a network error → 503, and the request is a signed HEAD to the right object URL.
- `verify_object`: missing, size 0, size mismatch, type mismatch, match.
- The existing `/UploadUrl` tests stay green after the `read_request` change.

## Not verified

R2 accepting a presigned HEAD has not been checked live. The live R2 check (`backend/scripts/r2_presign_check.py`) has not run yet.
