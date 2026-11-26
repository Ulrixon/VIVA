# Task 18.1: Playwright end-to-end test (Anil Kommineni)

## 2026-11-23 — Scaffold (branch `e2e-playwright`, from local main `4e5c12f`, uncommitted)

Decision (user, 2026-11-23): option A, run against the hosted dev app (`viva-dev.pages.dev`, `viva-dev-api`), not a local stack. Reason: the transcriber and grader workers poll the hosted API, so only hosted dev exercises the real transcribe step.

What was built (facts)
- `e2e/` is its own npm package (`@playwright/test` 1.65.0, released 2026-11-05), kept out of `frontend/` dependencies.
- `tests/full-flow.spec.ts`: one serial scenario with a `test.step` per stage: instructor signs in → creates exam (1 question, 1 criterion) → publishes → uploads roster CSV → student records (fake camera/mic playing `fixtures/answer.wav`) → attaches generated PDF → uploads and submits → wait for "Ready for review" (default 15 min) → instructor Override score → approve → `GET /ExportGrades`.
- `fixtures/answer.wav`: ~20 s macOS `say` text-to-speech, synthetic content. The PDF and CSV are generated at run time (`support/files.ts`).
- Settings are environment variables (`e2e/.env.example`); `e2e/.env` is Git-ignored. Traces are off unless `E2E_TRACE=1` locally, because a trace records typed passwords and bearer tokens.
- `.github/workflows/e2e.yml`: `workflow_dispatch` only, concurrency 1, uploads the HTML report.

Findings (facts)
- `main` has no Export button in the frontend; nothing calls `GET /ExportGrades` (backlog 15.3 is marked Done in Sprint 4). The test calls the API directly.
- Approved exams can't be deleted (`grade_approvals` ON DELETE RESTRICT), so each run leaves one exam in the E2E course.

Verification (2026-11-23, local)
- `tsc --noEmit` passes; `playwright test --list` finds the scenario.
- Hosted smoke check (temporary, deleted): the login page's Email/Password/Sign in selectors and the fake camera/mic work against `viva-dev.pages.dev`.

Not verified
- (Superseded 2026-11-23: the full scenario now passes; see "First full pass" below.)

Open (needs team)
- Rahil's OK to write E2E data to hosted dev and add the workflow secrets.
- Create the synthetic E2E instructor and student accounts and the E2E course; put credentials in GitHub secrets.

## 2026-11-23 — E2E account setup script

- Added `database/seed_e2e_data.sql` (facts): same pattern as `seed_test_data.sql`. Accounts are created in the dashboard (Auto Confirm), never by inserting into `auth.users`. The script sets roles, creates course `E2E 100` (Fall 2026, 001) and enrolls the instructor (instructor) and student (student). It is idempotent.
- Not run against any project yet.

- Added `database/create_e2e_users.sh` (2026-11-23): creates both E2E accounts, already confirmed, through the Auth Admin API. It prompts for the URL, key and passwords and echoes none of them. New `sb_secret_` keys go only in the `apikey` header (a non-JWT key in `Authorization: Bearer` is rejected); legacy `eyJ` keys go in both.
- 2026-11-23: the user ran it against hosted Supabase project `mrfgptvywxcdxqyczxwh` (user report; not checked by the assistant). `seed_e2e_data.sql` had failed earlier only because the accounts were missing.
- 2026-11-23 first full run: failed in "instructor creates the exam" because `getByLabel(/^Course/)` also matched the nav link "Courses". Fixed by scoping builder fields to `form.exam-builder__main` and using the Course combobox role. Sign-in passed against hosted dev. No exam was created.
- 2026-11-23 second run: failed at "Question 1" (the sample-answer textarea's accessible name also contains it; names match as substrings). Made all plain-string locators exact.
- 2026-11-23 third run: exam created and published (hosted exam #18, title "E2E BST 2026-11-24 03:54 a4jo"), then failed at the student list. Fixes: wait until the roster has loaded before choosing the file (the upload silently ignores earlier files); the preview and roster are `region`s, not `table`s. Also checked the remaining locators against the source: the score textbox is named "Score / <max>", so it is now matched by prefix.
- 2026-11-23 fourth run: recording, PDF upload and submit all worked on hosted dev (exam "E2E BST 2026-11-24 04:09 ilhy", submission #74), but the test waited for the "Submission receipt" panel. After a confirmed submit the page instead shows heading "Submitted" and "...been recorded for <title>. Submission #<id>." Assertion changed to that.

## 2026-11-23 — First full pass

- Verified (user-run, `.last-run.json` status passed): the whole scenario passed against hosted dev in 2.4 min: create exam → publish → roster → record/upload/submit → transcribed to "Ready for review" → Override score → approve → `GET /ExportGrades` 200 text/csv. Transcription took well under the 15 min limit on this run.
- Hosted dev now holds leftovers from the failed runs: draft exam #18 and the exam "E2E BST 2026-11-24 04:09 ilhy" with ungraded submission #74, plus the approved exam from the passing run.
- Not yet done: GitHub secrets and a CI run of `.github/workflows/e2e.yml`.
