# Instructor exam setup — tasks 6.7 and 7.5

Settings and student-list controls are mounted on the real **`/instructor`** route. This integration starts from main `c779524` and reuses existing backend routes. It adds no backend, SQL, credentials or cloud resources, does not mount the PDF control, and does not include the separate rubric/content editor in PR #32.

## Use the real page

Sign in as an instructor with an instructor enrollment in a course. Use the existing public `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_API_BASE_URL` configuration. Requests obtain fresh session tokens and refuse a different instructor's session; privileged credentials remain on the backend.

1. Create an exam with the existing Builder. Only verified creation opens its setup automatically; failed requests never fabricate IDs or start settings/import writes.
2. Or choose **Setup course → Saved exam → Open selected exam**. The list uses `GET /exams?course_id=...`. Opening another setup explicitly confirms replacing local edits and an unconfirmed file selection; it never removes saved students.
3. Both controls are visible before creation, but writes stay disabled without a saved exam. The **Active setup** label identifies their target independently of the create form above.
4. Non-secret IDs go into `setup_course` / `setup_exam` URL parameters. Refresh reopens the exam only after successful instructor/course/list/settings requests. URLs do not authorize access.

## Settings

`GET /exams/{id}/settings` loads values/revision; `GET /exams/{id}/graders` loads eligible staff. The page owns the controlled draft. **Update Exam** sends the existing `PUT /exams/{id}/settings` payload:

```json
{
  "due_at": null,
  "is_published": false,
  "grader_ids": [],
  "expected_updated_at": "<exact saved server timestamp>"
}
```

This is an explicit second operation on a saved exam, not extra fields added to `POST /UploadAssignment` or an atomic create-and-settings transaction. The backend already validates/saves settings and grader assignments atomically. Existing date/time helpers preserve unchanged timestamps and reject invalid/ambiguous edited wall times.

Saved badges change only on verified success. Failures retain edits and previously loaded values. `409`, lost/aborted replies, 5xx/408, unexpected success statuses or malformed replies require reconciliation; no automatic write retry occurs. **Reload saved settings (discard edits)** replaces the draft only after successful GET. **Retry eligible graders** retains dirty fields. A sent request cannot be undone by navigation.

Settings saves advance the exam revision. The separate content/rubric editor must refresh its revision before its next PUT; do not reuse a pre-settings `expected_updated_at`.

## Student-list import

`GET /StudentList?exam_id=...` loads the current roster before import. The adapter follows the [reviewed roster contract](../api/student-list-contract.md), not the old provisional mock envelope. `POST /UploadStudentList` happens only after preview and explicit **Confirm student list**.

- Existing UTF-8 CSV: `email` required; `full_name`/`sis_user_id` optional; 1 MiB/1,000 rows. This PR does not add Excel/Canvas support or invent a product-level format agreement. Local malformed/duplicate rows block submission.
- Optional names/SIS IDs are accepted but not stored. Canonical names come from profiles and may be `null`; invitations always have `full_name: null`.
- POST success is **200**, with `exam_id`, opaque `revision`, full `roster`, counts and `rejected: [{index, code}]`. Eligible rows may already be saved while others are rejected. Zero-based indices map to physical CSV lines, including quoted/multiline records.
- Partial results update only the verified complete roster and retain rejected-row feedback. The same processed file cannot be confirmed again; select a corrected file. Existing active rows cannot disappear or silently become invites.
- Rejections/uncertain requests retain roster and draft. Unknown imports remain blocked per exam across switches. **Reload current roster** clears the gate only after the sent operation settles and a new authoritative GET succeeds; a new array, POST revision or stale GET never unlocks it.
- Add-only import never deletes students, submissions or grades. The separate `PUT /UpdateStudentList` contract owns removal/editing.

Pending writes lock setup navigation/reloads. Reads are abort/identity/serial guarded; earlier exam replies cannot overwrite the current setup. Page memory is not durable idempotency or proof of rollback. Full remounts require fresh authoritative reads; backend authorization/revisions remain essential.

## Review without real services

Open `/previews/exam-builder/` in Vite dev or this PR's Pages preview after deployment. The same setup components/adapters sit below the Builder with a strictly in-memory provider. Open synthetic course/exam41, or create an exam. Try settings success/conflict/lost-reply and roster success/partial/403/lost-reply. Lost replies deliberately follow an in-memory commit: reload demonstrates reconciliation, not rollback. Refresh/Reset clears synthetic state, never real records.

The real `/instructor` never falls back to fixtures. Normal builds exclude all review providers/entries; the existing `VIVA_EXAM_BUILDER_PREVIEW` flag includes this entry only in review builds.

## Verification and release limits

October24 local checks: **1,155 frontend + 581 backend + 93 synthetic SQL = 1,829 tests**, lint/TypeScript, ordinary all-five exclusion and combined all-five inclusion. Compiled Chromium checked the actual instructor route using a synthetic Supabase SDK session and intercepted authenticated GET/PUT/POST: exact revisions, create-to-setup, URL reopening/reload, invalid/partial/error imports, uncertainty, exam isolation and desktop/375/320 layouts. These are not hosted Auth/persistence tests. Existing settings/My Exams/speech/Builder/roster regressions also pass. Existing Vite/Starlette warnings and PGlite PG18.6/WASM/single-connection limitations remain.

Hosted acceptance still requires authorized verification of existing settings/roster RPCs, key/grants and approved synthetic accounts/exams, then real save/reload/publication/grader authorization and valid/partial/rejected roster imports. Frontend/backend deployments do **not** install SQL. Do not reset, seed or rerun a whole schema on hosted data just to obtain a demo. This PR performs no such operation, hosted write or main merge.
