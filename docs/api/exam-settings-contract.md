# Task 6.7 — Proposed exam settings contract

Integration update (2026-10-24): **Exams → New Exam/Edit** on `/instructor` mounts the panel inside the Builder's right column and binds it automatically to the opened/created saved exam. No additional exam picker is needed. Existing GET/PUT routes and controlled drafts remain; the API payload is not injected into creation, and settings are an explicit revision-checked second operation. See the [navigation guide](../frontend/instructor-exam-setup.md) for loading/reload/recovery and hosted gates. Dated pre-Builder/local-only statements below are historical. No hosted write acceptance is claimed.

Status (2026-10-12): implemented on `feat/exam-settings-panel` as a reusable controlled component and a proposed API for **existing saved exams**. The user chose this scope because Wei-Ju's Exam Builder and Anil's exam save/reload contract are not available on the fetched `main` (`e722ef8`). This is **not an agreed team contract or a complete Builder integration**, and no hosted migration or backend deployment was performed.

The user subsequently requested a visual review PR. A tracked [mock component preview, design comparison, and screenshots](../previews/exam-settings.md) is included for that review. Its frontend-only PR deployment does not call the API or change the database/backend, and does not constitute hosted settings acceptance.

The user then requested PR #20 be updated for merging the reusable scope. It is moving to teammate review, not being merged by the assistant. **Merging changes under `backend/` automatically deploys Worker code; neither that deployment nor a green health check installs the RPC migration.** Settings routes return 503 until required configuration/RPCs exist. Reviewers must agree the database rollout and handle the pending backend pre-PR/hosted acceptance report before merging; Builder integration and full task 6.7 acceptance remain separate pending gates.

## Team handoff

- Wei-Ju: mount `frontend/src/components/ExamSettingsPanel.tsx` inside the existing Builder. Keep its `value` in the same parent form state as questions, rubric, and other exam fields; do not introduce an independently saving form.
- Anil: review the route names, field names, nullable deadline, grader eligibility, and optimistic concurrency behavior below. The roles document proposes `PUT /UpdateExamSettings*`, but supplies no payload; the REST-style paths here are a proposal, not an assertion that Anil agreed to them.
- Database owner: review and apply section 12 of `database/viva_schema.sql` ("Server-only exam functions") to any database built from an earlier version of that file. Applying it is a separate release prerequisite. It adds RPC functions, not exam columns or test accounts.
- Release owner: verify the backend-only `SUPABASE_SECRET_KEY` Worker Secret, deploy the reviewed backend, then test with authorized synthetic accounts/exams. Never put this key in a frontend variable, CI log, Terraform state, or browser request.

Task 6.3 / PR #19 merged into main on 2026-10-13 and is preserved by this branch's main integration. Both routers share one CORS configuration, retaining settings GET/PUT and PDF-upload POST/filename headers. Upload and settings repositories keep their separate permission/failure semantics; neither real Builder integration is complete. Additional settings, question count, student preview, voice input, results/feedback, and the remaining design walkthrough are not implemented here.

## Proposed endpoints

All calls require `Authorization: Bearer <Supabase user access token>`. Exam and course IDs are positive PostgreSQL BIGINT **strings**, including IDs larger than JavaScript's safe integer range.

| Method and path | Purpose | Permission |
| --- | --- | --- |
| `GET /exams/{exam_id}/settings` | Reload the saved settings and revision | Active instructor enrollment in the exam's course |
| `PUT /exams/{exam_id}/settings` | Save settings and replace exam graders atomically | Same as above; current revision required |
| `GET /exams/{exam_id}/graders` | Load eligible grader options | Same as above |
| `GET /exams/{exam_id}` | Read visible exam metadata, without the staff roster/settings revision | Course instructor; assigned course TA; or published exam's active rostered course student |
| `GET /exams?course_id={course_id}` | List only exams visible to that caller in that course | Same per-exam filter; no enrollment returns 403 |

PUT body (all four fields required; unknown fields rejected):

```json
{
  "due_at": "2026-10-30T23:59:00Z",
  "is_published": false,
  "grader_ids": ["22222222-2222-4222-8222-222222222222"],
  "expected_updated_at": "2026-10-12T14:00:00.123456Z"
}
```

The UUID and timestamp are illustrative, not an existing hosted account or exam. `due_at: null` means no deadline; `grader_ids: []` removes exam grader assignments. No rule requiring a future deadline or at least one grader is invented. The proposed request limit is 100 unique grader IDs. Every selected grader must be an active, same-course TA or instructor; an account-level instructor role alone is insufficient.

GET settings and successful PUT return the canonical saved state:

```json
{
  "exam_id": "1",
  "course_id": "1",
  "due_at": "2026-10-30T23:59:00Z",
  "is_published": false,
  "grader_ids": ["22222222-2222-4222-8222-222222222222"],
  "updated_at": "2026-10-12T14:01:00.123456Z"
}
```

Retain the exact `updated_at` string and send it unchanged as `expected_updated_at`. A stale revision returns **409**; reload, compare, and reconcile explicitly, rather than silently overwriting another editor. Anil's eventual shared Builder save must also update this revision and use a single transaction for all Builder fields; this API must not be chained after a separate question/rubric save and described as an atomic whole-exam save.

GET graders returns an array of `{id, label, course_role}`. The frontend adapter maps these to `{id, label, courseRole}` and settings to `{examId, courseId, dueAt, isPublished, graderIds, updatedAt}`.

## Controlled panel integration

The panel accepts `value`, `onChange`, `savedValue`, `graderOptions`, `graderStatus`, `onSave`, `saving`, `dirty`, and optional `error`/`disabled`. Its form value is `{dueAtLocal, isPublished, graderIds}`. It owns neither saved data nor network requests. `onSave` is the Builder's shared save callback, not a nested submit.

Use `examSettingsFromSnapshot(saved)` to initialize the shared settings value; `examSettingsToPayload(value, graders, saved)` proposes the fields to merge into the agreed exam payload. `createExamSettingsApi(apiOrigin)` in `frontend/src/lib/examSettingsApi.ts` is a saved-exam load/graders/save adapter while the full Builder contract is pending. Pass the signed-in session's access token for each call; do not persist it in this adapter.

The parent must:

1. Load the settings snapshot and course-scoped graders; distinguish loading, failure, and an empty eligible list.
2. Keep user edits until save succeeds. Do not clear existing assignments because grader loading failed, automatically save on mount, or overwrite a dirty form with a late reload response.
3. Save the complete shared Builder form with one agreed transaction; update `savedValue`/revision only from a successful canonical response.
4. On a known rejection, retain edits and show the error. On a timeout, abort, or network failure, the database may already have committed: reload and reconcile before retrying. The adapter never retries writes automatically.
5. Confirm whether to discard or reconcile dirty settings before switching exams. Ignore late responses for the previous exam.

Dates use the device's labelled time zone and are sent as offset-aware timestamps. Invalid dates and nonexistent/ambiguous edited DST wall times are rejected. Unchanged saved deadlines retain their exact original instant, seconds, and microseconds, even during a repeated DST hour. The publish badge describes **saved** visibility; an unsaved toggle does not claim students can already see the exam.

## Backend and database safeguards

The existing auth dependency verifies the user with Supabase Auth. The RPC receives `p_actor_id` exclusively from this verified identity, never from client input. Each SQL function is `SECURITY INVOKER`, with an empty search path and qualified table names. Execute is revoked from `PUBLIC`, `anon`, and `authenticated` and granted only to `service_role`. Browser clients must not call these identity-parameter RPCs directly.

The backend calls PostgREST with `SUPABASE_SECRET_KEY` in the `apikey` header; a modern `sb_secret_*` key is not sent as a bearer token. Such a key bypasses RLS, so the explicit database authorization checks are mandatory. See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

The save RPC locks the exam, checks the current instructor enrollment and active profile, validates every grader, checks the revision, updates `exams.due_at` / `is_published` / `updated_at`, and replaces `exam_graders` in one database transaction. Any rejection rolls back the entire save. Co-instructors are allowed; `created_by` ownership and account-level admin status do not bypass course permission checks.

Student detail reads deny unpublished exams and inactive/removed rosters; list reads filter them out without leaking exam metadata. Assigned TAs can read the exam; unassigned TAs cannot use the new backend read path. This does **not** implement scoring endpoints: future submission grading must also verify `submission_graders`. Existing direct-browser exam RLS permits course staff to read metadata and is unchanged; it must never be treated as permission to grade.

Responses: 401 missing/invalid session or inactive profile; 403 permission failure; 404 nonexistent exam; 409 stale save; 422 invalid body or ineligible grader; 503 unconfigured/unreachable database service or missing RPC migration. Database diagnostics and credentials are not returned. SQL custom status codes follow [PostgREST error handling](https://postgrest.org/en/v12/references/errors.html).

CORS permits the current Pages origin, `pr-N.viva-dev.pages.dev` previews, and localhost/127.0.0.1 port 5173, with GET/PUT/POST and Authorization/Content-Type/X-Filename. POST and the filename header preserve task 6.3's upload flow; cookie credentials are disabled. Other future frontend origins require an explicit allowlist change; CORS is not authorization.

## Acceptance and remaining release work

Local verification covers controlled state, save failures, dates/time zones, API validation/authentication, and transactional SQL with synthetic data. This is not evidence of hosted settings persistence or integration into Wei-Ju's Builder.

Run `uv run --locked pytest` in `backend/`; `npm test`, `npm run lint`, and `npm run build` in `frontend/`; and `npm ci --ignore-scripts` then `npm test` in `database/` (Node >=22.22.3). The database suite uses pinned PGlite/PostgreSQL 18.6 with synthetic identities; it does not verify hosted Supabase, PostgreSQL-15 compatibility, or concurrent sessions. PostgreSQL 15 is the schema's documented target, not a verified hosted engine version. `database-tests.yml` runs it without cloud credentials for relevant changes; a path-filtered check must not be globally required without an always-running gate. New local databases built by `init_db.sh` include section 12. On an existing hosted database, applying section 12 is an explicit database-owner action, not an automatic side effect of `supabase db push`.

Before task 6.7 can be called fully done:

- Agree the contract and mount the panel in the real Builder's shared form.
- Review/apply the migration and verify production grants; deploy the reviewed backend.
- Save a due date, publication state, and multiple eligible graders through the real Builder; reload from hosted Postgres and compare the values.
- As an active rostered student, verify an unpublished exam is absent from the list and its detail request is denied; publish/save and verify it becomes visible; unpublish/save and verify it disappears again.
- As an assigned TA, verify access; remove the assignment and verify access is immediately denied. Test submission-specific grading separately when those routes exist.
- Attempt a cross-course/inactive/student grader and a stale revision; verify settings and assignments remain unchanged after every rejection.
