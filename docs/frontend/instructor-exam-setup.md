# Instructor exam setup — tasks 6.7 and 7.5

Exam Settings are inside **New Exam/Edit Exam** at `/instructor`. **Student List Upload** has its own left-sidebar destination at `/instructor/students`. Both use existing backend routes, with the rubric/content editor from merged PR #32 preserved. No backend, SQL, dependency or cloud resources are added. The PDF control remains a separate integration.

## Use the real page

Sign in as an instructor with an instructor enrollment in a course. Use the existing public `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_API_BASE_URL` configuration. Requests obtain fresh session tokens and refuse a different instructor's session; privileged credentials remain on the backend.

1. In the left sidebar, choose **Exams → + New Exam**. The Builder opens with questions/rubric on the left and **Save Exam / Exam Settings & Publish** on the right. Settings stay disabled until the exam has a saved ID. No separate exam selector or CSV control appears inside the Builder.
2. Fill the title, course and questions, then **Create Exam**. Only a verified creation enables settings for that returned exam. Set the due date, publication and graders, then choose **Update Exam** to save settings. Content creation and settings are two explicit operations; publication is never implied by creating a draft.
3. To change an existing exam, choose **Exams → Edit** beside it. Content and settings load for the same exam automatically. No second **Open selected exam** step is needed. Settings remain visible beside the saved receipt and while editing; entering a date cannot submit the content form.
4. For a roster, choose **Student List Upload** in the left sidebar. Select **Setup course → Saved exam → Open selected exam**, then choose a CSV, inspect its preview/errors and **Confirm student list**. Existing students stay visible on validation/upload failures. This screen has no settings panel. Below 768px, the left sidebar uses a compact **Students** label for this same destination. The sidebar stays visible while the page scrolls.
5. Switching between the two sidebar destinations preserves local content/settings drafts, roster selection and uncertain-import recovery. Sent writes disable navigation until they settle. **Back to Exams → + New Exam** starts fresh settings and never retains an older saved exam's ID.
6. Non-secret `setup_course` / `setup_exam` URL parameters support reopening after refresh through authorized course/content/settings reads. The URLs do not authorize access.
7. Account email and role appear at the top right. Open the account dropdown and choose **Sign out**. The sign-out action is only inside that dropdown. Escape returns focus to the account control; clicking outside also closes it. Repeated clicks during sign-out do not send another request. The page returns to login when Supabase clears the local session, including when its logout endpoint returns an error. If an error leaves the session active, the dropdown shows a retry message.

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

Content and settings saves advance the same exam revision. A page-owned synchronous lock prevents overlapping content/settings/import writes. A verified settings save advances the open content editor's revision only when its baseline exactly matches the settings write's expected revision; dirty content fields stay intact. Before content updates, a fresh content GET verifies both revision and submission lock; a mismatch blocks saving and asks for an explicit reopen, rather than overwriting the draft. A content save retains active settings edits but requires **Reload saved settings (discard edits)** before the next settings save. Backend authorization/revision checks remain the authority for concurrent changes from other pages/users.

## Student-list import

`GET /StudentList?exam_id=...` loads the current roster before import. The adapter follows the [reviewed roster contract](../api/student-list-contract.md), not the old provisional mock envelope. `POST /UploadStudentList` happens only after preview and explicit **Confirm student list**.

- Existing UTF-8 CSV: `email` required; `full_name`/`sis_user_id` optional; 1 MiB/1,000 rows. This PR does not add Excel/Canvas support or invent a product-level format agreement. Local malformed/duplicate rows block submission.
- Optional names/SIS IDs are accepted but not stored. Canonical names come from profiles and may be `null`; invitations always have `full_name: null`.
- POST success is **200**, with `exam_id`, opaque `revision`, full `roster`, counts and `rejected: [{index, code}]`. Eligible rows may already be saved while others are rejected. Zero-based indices map to physical CSV lines, including quoted/multiline records.
- Partial results update only the verified complete roster and retain rejected-row feedback. The same processed file cannot be confirmed again; select a corrected file. Existing active rows cannot disappear or silently become invites.
- Rejections/uncertain requests retain roster and draft. Unknown imports remain blocked per exam across switches. **Reload current roster** clears the gate only after the sent operation settles and a new authoritative GET succeeds; a new array, POST revision or stale GET never unlocks it.
- Add-only import never deletes students, submissions or grades. The separate `PUT /UpdateStudentList` contract owns removal/editing.

Pending writes lock setup navigation/reloads and editor/list navigation. Reads are abort/identity/serial guarded; earlier exam replies cannot overwrite the current setup. Page memory is not durable idempotency or proof of rollback. Full remounts require fresh authoritative reads; backend authorization/revisions remain essential.

## Review without real services

Open `/previews/exam-builder/` in Vite dev or the PR Pages preview. The real list, Builder, settings and roster components use strictly in-memory providers. Choose **Exams → + New Exam**, or **Edit** the synthetic exam #41. Use the preview's **Student List Upload** navigation for CSV work. Try settings success/conflict/lost-reply and roster success/partial/403/lost-reply. Lost replies deliberately follow an in-memory commit: reload demonstrates reconciliation, not rollback. Refresh/Reset clears synthetic state, never real records.

[PR #33 review preview](https://pr-33.viva-dev.pages.dev/previews/exam-builder/) is available once that PR's Pages deployment succeeds. The authenticated page for that artifact is `https://pr-33.viva-dev.pages.dev/instructor`; it requires existing sign-in and backend CORS/configuration.

For local review, configure the public variables in Git-ignored `frontend/.env.local` as described in the frontend README, then run `npm run dev -- --port 5173` in `frontend/`. Open `http://localhost:5173/previews/exam-builder/` for the mock flow, `http://localhost:5173/instructor` for Exams, or `http://localhost:5173/instructor/students` for roster upload. Use port5173 for real services because it is in the backend's local CORS allowlist. A minimal mock CSV is `email` on the first line and a synthetic `@vt.edu` address on the next line. The documented instructor test email is `viva.instructor@vt.edu`; obtain its current password from the database owner, never from repository documentation or this guide.

The real `/instructor` never falls back to fixtures. Normal builds exclude all review providers/entries; the existing `VIVA_EXAM_BUILDER_PREVIEW` flag includes this entry only in review builds.

## Verification and release limits

October24 navigation follow-up: **1,267 frontend tests**, clean lint/TypeScript and production/all-five review artifact guards. Backend581 and SQL93 tests are unchanged from the previously verified source. Compiled actual-route checks cover automatic create/edit binding, settings outside the content form, retained controller/drafts through receipts, sidebar navigation and CSV partial/unknown recovery at1280/375/320. Synthetic session/intercepted-write checks do not establish hosted persistence. SQL uses PGlite PG18.6/WASM with a single connection; existing backend Starlette and production chunk-size warnings remain.

Implementation `dd80a58` passed Backend/Frontend/Pages CI and the hosted five-flow mock navigation check. Independent settings/My Exams/speech regressions also pass. Real instructor sign-in and local navigation were verified at desktop/375/320 while blocking all application-data writes; this verifies login/UI access without claiming real settings or roster persistence.

Hosted acceptance still requires authorized verification of existing settings/roster RPCs, key/grants and approved synthetic accounts/exams, then real save/reload/publication/grader authorization and valid/partial/rejected roster imports. Frontend/backend deployments do **not** install SQL. Do not reset, seed or rerun a whole schema on hosted data just to obtain a demo. This PR performs no such operation, hosted write or main merge.
