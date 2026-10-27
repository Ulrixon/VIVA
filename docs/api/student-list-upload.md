# Student-list upload — task 7.5

Updated 2026-10-24: open **Student List Upload** in the instructor's left sidebar, at `/instructor/students`. `InstructorExamSetup` provides the course/saved-exam selector and the real `StudentListUpload.tsx` control there, separate from New Exam's inline settings. It uses the [reviewed roster API](student-list-contract.md) from merged tasks7.3/7.4. See the [navigation guide](../frontend/instructor-exam-setup.md) for preview/confirm/reload and acceptance steps.

## CSV preview

Existing supported format: UTF-8 `.csv`, at most1MiB and1,000 records. Required exact header `email`; optional `full_name` (255characters) and `sis_user_id` (64). Header order may vary. BOM, CR/LF/CRLF, quoted commas, doubled quotes and physical line tracking are supported. Unknown/duplicate headers, wrong field counts, malformed quoting, duplicate emails or invalid rows block the client submission. vt.edu addresses are trimmed/lowercased. Excel/TSV/Canvas formats are not implied; product-level format/limit changes still need team agreement.

The parser performs no account lookup. Optional names/SIS IDs are accepted by the server but not stored; canonical roster names come from profiles and may be null. New/unverified accounts become invitations according to the backend contract, not frontend guesses.

Synthetic samples: [valid CSV](../../frontend/previews/student-list/samples/valid.csv), [invalid CSV](../../frontend/previews/student-list/samples/invalid.csv). Do not put real student data in previews, screenshots, tests, Git or AI memory.

## Authenticated HTTP boundary

- `GET /StudentList?exam_id=...` returns `{exam_id,revision,roster}`.
- Only explicit Confirm sends `POST /UploadStudentList` with `{exam_id,students:[{email,...}]}`.
- POST success is **200 only**: `{exam_id,revision,roster,added,invited,skipped,rejected:[{index,code}]}`.
- Canonical rows are `{email,full_name:string|null,status:active|invited}`; invitations have null names. Revision is opaque, not a client timestamp.
- Valid rows may already be saved when others are rejected. Counts cover processed entries; counts plus rejected entries must match the request. Rejected zero-based request indices map to original physical CSV starting lines.
- Successful responses must match the exam, contain unique valid roster rows and coherent counts, include non-rejected requested emails and preserve the baseline/latest existing roster. Optional profile metadata may legitimately change; membership cannot disappear or active students silently become invitations.
- GET uses no-store. Every request obtains a fresh identity-bound bearer token. IDs remain PostgreSQL BIGINT strings; no cookie credentials, cross-origin redirects, stored service keys or automatic write retries.

Partial success retains row feedback and prevents re-confirming the processed file. Select a corrected file for another explicit import; do not assume all rows failed. This control is add-only: it does not call `PUT /UpdateStudentList`, remove existing students, alter profiles or delete submissions/grades.

Known401/403/404/422 rejections retain roster and draft. Network/aborted replies, redirects, unexpected status/body and gateway errors are uncertain; POST409 is conservatively uncertain because the reviewed contract reserves revision409 for PUT. Fixed messages never display arbitrary server bodies. An uncertain request may already have committed.

## Parent-owned recovery

Keep one control mounted across exam selections. The actual page owns loaded roster/revision, per-exam uncertain state and pending-operation locks. It passes:

```tsx
<StudentListUpload
  examId={activeExam?.examId ?? null}
  roster={snapshot?.roster ?? []}
  rosterStatus={rosterStatus}
  api={rosterApi}
  onUploaded={acceptConfirmedRoster}
  onOperationChange={lockPageNavigation}
  onUncertain={markExamUncertain}
  uncertain={examRequiresReconciliation}
  reconciliationKey={successfulAuthoritativeGetEpoch}
/>
```

Do not use a changing React key, a new array, a POST revision or a synthetic reset to bypass an uncertain-write lock. The parent blocks switching/reloading during POST. Only a newly completed validated same-exam GET after that operation settles advances the reconciliation epoch and clears the parent's matching gate. Epochs observed during pending/loading cannot later unlock automatically. Reload failure preserves the old table.

Abort/serial/context guards retire stale file reads and API replies. Full page remounts require fresh authoritative reads; component memory cannot guarantee cross-session exactly-once saving or rollback. The backend retains authoritative account/course permissions, transaction behavior and add/remove semantics.

## Review previews and tests

`/previews/student-list/` remains synthetic-only and includes success, partial200, schema422, forbidden, lost/malformed replies, loading/concurrency/failure controls. Use **Reload mock roster** for explicit GET recovery. The integrated `/previews/exam-builder/` demonstrates the real parent owner and both controls. Neither calls a real Auth/API/database; only the signed-in `/instructor` route uses real services. Production builds exclude all mock providers.

Local Oct24 checks:1,155frontend +581backend +93SQL, lint/TypeScript, normal/combined preview guards. Compiled actual-route testing uses a synthetic Supabase SDK session and intercepted APIs; it verifies authenticated request wiring, URL reopening and saved-response reload, not hosted authorization/persistence. Partial/all-rejected responses, line mapping, invalid files, one dispatch, uncertain retry gates, stale contexts, baseline/latest roster retention, parent-refresh failures and1280/375/320 layouts are covered.

Remaining hosted gate: authorized synthetic instructor/exam fixtures, actual GET/POST and reload, server rejection/partial results, and role/course isolation. No migration, hosted account/invitation/roster write, backend deployment or main merge is performed by this integration. The previous Oct14 mock-only implementation remains in Git history; its old201/row_number/all-or-nothing assumptions no longer describe this adapter.
