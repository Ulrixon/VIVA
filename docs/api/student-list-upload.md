# Student-list upload — task 7.5 mock handoff

Status (2026-10-14): implemented on `feat/student-list-upload` from pulled main `e208e85`. The user explicitly authorized mocking the unavailable parser/API contract and completing as much reusable work as possible. **This is not Rahil's agreed contract, a live roster API, or the actual Exam Builder.** No hosted students, invitations, rosters or database records are created.

`StudentListUpload.tsx` provides file selection, a separate import preview, row-level feedback and an explicit Confirm button. Its parent supplies the saved exam, existing roster, loading state, API adapter and success callback. The current roster stays visible throughout validation and upload failures. This component is a section, not a nested form or whole-exam submit.

## Provisional mock format

UTF-8 `.csv`, at most 1 MiB and 1,000 student records. Format and limits are mock implementation choices, not product decisions or teammate agreement. Excel workbooks, TSV and Canvas roster exports are not implicitly supported.

| CSV header | Mock rule |
| --- | --- |
| `email` | Required; valid exact `vt.edu` address, at most 255 characters; surrounding spaces trimmed, lowercased |
| `full_name` | Optional; blank omitted, at most 255 characters |
| `sis_user_id` | Optional; blank omitted, at most 64 characters |

Header order may vary; names are exact after trimming. Unknown, repeated or missing headers are rejected. Supports BOM, CR/LF/CRLF, quoted commas and doubled quotes. Quoted newlines are parsed with physical line numbers but control characters inside student fields are invalid. Wrong field counts, malformed quoting, duplicates within the file (case-insensitive) and invalid rows receive useful feedback. **Any invalid row blocks the whole import**, not just that row. There is no account lookup during parsing; an unknown account must not be rejected merely because it has not signed up.

Synthetic sample files: [valid](../../frontend/previews/student-list/samples/valid.csv) and [invalid](../../frontend/previews/student-list/samples/invalid.csv). Do not use actual student data in public previews/screenshots, fixtures, Git or the AI memory bank.

## Provisional HTTP boundary

The ready-to-adapt client makes one authenticated `POST /UploadStudentList` only after explicit confirmation, using a fresh session token supplied by the parent. It has no default project URL or Supabase import. Tests/preview inject a fake fetch implementation; preview uses no real HTTP call.

```json
{
  "exam_id": "9007199254740993",
  "students": [
    { "email": "synthetic.new@vt.edu", "full_name": "Synthetic student", "sis_user_id": "MOCK-001" }
  ]
}
```

Saved exam IDs are positive PostgreSQL BIGINT decimal strings, never unsafe JavaScript numbers. Only normalized validated fields are serialized; the filename/file bytes are not sent. The adapter revalidates drafts before authentication/networking. HTTPS API origin or local loopback HTTP only; no URL credentials/query/path, redirects, cookie credentials, credential storage or automatic retry.

Proposed successful `200`/`201` response:

```json
{
  "exam_id": "9007199254740993",
  "roster": [
    { "email": "synthetic.existing@vt.edu", "full_name": "Synthetic existing student", "status": "active" },
    { "email": "synthetic.new@vt.edu", "status": "invited" }
  ],
  "added": 0,
  "invited": 1,
  "skipped": 0
}
```

The response must match the exam, contain unique canonical students with valid statuses and coherent counters, and include all requested emails. The control additionally checks against the **latest** parent roster: no previously saved email/metadata disappears or active student is demoted. Only then is `onUploaded` invoked with a defensive copy. No optimistic roster clearing or update occurs.

Mock import behavior is **add-only**: existing rows are retained/skipped, new emails become pending invites, repeated imports skip those entries. The mock does not resolve Auth accounts; `added = 0` is intentional. It does not invoke `PUT /UpdateStudentList`, infer replacement/removal, create signup accounts or alter profiles. The existing schema preserves removed roster records and has pending invitations; Rahil must implement authorization and transactional all-or-nothing persistence, not trust these client checks.

Mock `422` may return `{ "errors": [{ "row_number": 2, "code": "ineligible_student" }] }`. Only known codes (`invalid_email`, `duplicate_email`, `ineligible_student`) for rows present in this draft produce sanitized messages. Other response text is not displayed. Row numbers are physical starting CSV lines; a JSON API will need an agreed mapping or stable row identifiers.

Known `401`/`403`/`404`/`409`/`422` rejections keep both tables intact. Network failures, redirects, `408`/5xx, unexpected statuses and malformed success bodies are **unknown outcomes**, not proof that nothing saved remotely. Confirmation is locked for that exam, even after switching away and back. Keep the draft/displayed roster, reload authoritative roster data, then remount the section only after a successful reload to recover. Never automatically retry or delete rows to recover. Cancelling a request after sending does not guarantee rollback.

## Parent integration boundary

```tsx
<StudentListUpload
  key={savedExam.id + ':' + successfulRosterReloadVersion}
  examId={savedExam.id}
  roster={savedRoster}
  rosterStatus={rosterStatus}
  api={reviewedStudentListApi}
  onUploaded={(result) => setSavedRoster(result.roster)}
/>
```

Construct the reviewed adapter outside render or memoize it; supply `getAccessToken` from the authenticated application session. Keep saved roster state separate from file/draft state. Treat `onUploaded` as a non-throwing commit of the confirmed snapshot. Only a successfully loaded authoritative roster may advance the reload version. File reads/uploads use version/context guards and AbortSignal to ignore stale file/exam/unmount responses. Changing the selected exam must also load its correct roster; a label change alone is not data loading. Both saved/unpublished exam authorization remain backend responsibilities.

The mock control remembers uncertain exams across its inner exam-session switches. A full outer unmount/remount resets that memory: the real owning setup screen must persist the reconciliation-required state outside this component and block imports until an authoritative roster reload succeeds. Do not change its outer `key` merely to retry a failed upload. This integration gate remains pending; a local component cannot prove remote rollback or provide cross-session recovery.

The reusable section is not mounted in `InstructorHome.tsx`: current main has only a placeholder, no real exam setup screen. The mock preview is the review surface, not a fabricated production Builder.

## Manual mock preview and verification

Run from `frontend/` with Node 22.22+:

```sh
npm ci
npm run dev
```

Open **http://localhost:5173/previews/student-list/**. No `.env` or login is needed for that independent entry. Download a sample and select it; valid rows enable Confirm. Verify both existing rows remain after success; the new rows show Pending signup. Select invalid rows and verify messages/disabled Confirm/zero request count. Switch mock responses to permission rejection, row rejection, interrupted connection or malformed success; verify the saved table and file preview stay intact. Reset only resets synthetic memory; it is not a real roster reload. Unsaved/loading/error contexts block import.

```sh
npm test
npm run lint
npm run build
node scripts/check-settings-preview-build.mjs production
node scripts/check-student-list-preview-build.mjs production
VIVA_EXAM_SETTINGS_PREVIEW=true VIVA_STUDENT_LIST_PREVIEW=true npm run build
node scripts/check-settings-preview-build.mjs preview
node scripts/check-student-list-preview-build.mjs preview
npm run preview
```

Built review entry: **http://localhost:4173/previews/student-list/**. PowerShell users set the two environment flags with `$env:NAME = 'true'` and remove them before normal builds. Existing Pages CI enables mocks only for PR artifacts and guards both preview inclusions/normal-build exclusions. [PR #22](https://github.com/Ulrixon/VIVA/pull/22) is open for mock-scope review; its hosted entry is **https://pr-22.viva-dev.pages.dev/previews/student-list/**. On 2026-10-14, implementation head `0443bbd` passed hosted backend/frontend tests and Pages deployment, and the hosted demo passed the same desktop/mobile synthetic browser flows with no external requests/page errors. Both sample downloads returned HTTP 200/text-csv. Recheck current-head CI after any subsequent push. This frontend-only publication does not deploy a backend or prove real roster persistence.

Tests include synthetic parser cases, injected fetch success/rejections/unknown outcomes, roster preservation and initial accessible SSR states. SSR does not fire browser events; the file selection, async Confirm, context change and failure flows also require the browser checks/manual walkthrough. The preview has separate roster fixtures per exam, concurrent-addition and refresh-failure controls to exercise recovery. Existing React Router/account guards and backend routes remain unchanged.

Local verification on 2026-10-14: **394 frontend tests, 264 backend tests and 29 SQL tests passed** (687 total). Frontend lint/typecheck and normal/flagged preview artifact checks passed. Actual browser flows passed at 1280/375/320px: valid selection/confirmation, invalid/duplicate rows, repeated imports, single submit, permission/row rejection, network/malformed-result uncertainty, old roster/draft retention, unsupported file, loading/unsaved contexts, out-of-order reads, exam switch cancellation/isolation, concurrent addition and parent refresh failure, refresh reset. No external requests or page errors. The SQL suite is synthetic PGlite, not hosted Supabase. One existing Starlette deprecation warning remains; prior development dependency audit findings were not remediated by this task.

## Still required with Rahil / Builder owner

1. Approve actual supported file format/required columns/limits, header and duplicate/SIS rules, and privacy/retention policy. Replace the isolated mock parser/types if different.
2. Agree exam identifier/payload/response/error mapping, existing-account vs invite results, transactional failure semantics and roster revision/concurrent-update handling.
3. Agree `POST /UploadStudentList` add/import versus `PUT /UpdateStudentList` add/remove/reactivation; no destructive replacement is assumed. Preserve submissions and cancelled/removed record history.
4. Mount this section in the real instructor setup screen, wire real session/API and authoritative roster reload/recovery; verify instructors/co-instructors versus unauthorized roles on the backend.
5. Verify hosted persistence/reload with approved synthetic fixtures: valid import affects the selected exam only; invalid/rejected requests cause no partial changes; existing roster remains intact.

Mock flow completion does not satisfy these real integration/persistence gates or imply teammate agreement.
