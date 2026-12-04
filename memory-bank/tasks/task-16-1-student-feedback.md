# Task 16.1 — Student feedback API (Rahil Desai)

## 2026-11-26
- `GET /Feedback?submission_id=`: the owning student's approved per-criterion scores and comments, the earliest marked evidence time per criterion, `final_comment` and a signed video link. Consumer: 16.2 (Cheng-Shun Chuang, PR #95), whose proposed shape it keeps.
- Schema section 36 `viva_student_feedback`. Checks: active account (PT401), positive ID (PT422), submission exists (PT404), then owner with course role `student` and an `active` roster entry (PT403). Staff and admins get 403, per `docs/Roles and Permissions.pdf` §4.4.
- Not approved (no `grade_approvals` row, or the submission is not active and `approved`): `{student_id, exam_id, submission_id, approved: false}` only. Approved: the main grader's scores (the same rule as the export, section 20); a missing main grader or score is PT409 `grades_incomplete`.
- `final_comment` is the summary accepted through `POST /SummaryReview` (19.3, PR #98, merged 2026-11-30), or `null` when none was accepted.
- Contract `docs/api/feedback-contract.md`; design `docs/superpowers/specs/2026-11-26-student-feedback-design.md`; plan `docs/superpowers/plans/2026-11-26-student-feedback.md`.
- Implementation calls, not team-decided: pending feedback is 200 `approved:false` rather than 403 (matches the 16.2 consumer); the route accepts any signed-in account and the SQL decides; a 404 carries `submission_not_found`.
- Same branch: `viva_upload_complete` (sections 19, 27) and `viva_submit_exam` (section 27, used by section 33) now refuse a new attempt with `grades_locked` after approval, as section 28's comment already said. Before this, a student could replace an approved submission, which the export then dropped. `/UploadUrl` still hands out an upload link after approval; completion refuses it.
- Tests: database 349, backend 1916, passed locally on 2026-11-30 after merging main (19.3). PR #107 open, reviewer Anil Kommineni requested. CI unverified at the time of writing; not deployed.
- Open decision: may an admin read feedback? Interim: no (403), as the permission matrix says.
- Dependency: review of sections 36, 19 and 27 changes — Anil Kommineni (schema owner).
- Dependency: apply section 36 and reapply sections 19 and 27 (or `database/migrations/2026-11-11-submit-exam.sql`) to hosted Supabase; the backend deploy runs no SQL. Until then the live `/Feedback` returns 503.
- Dependency: 16.2 confirms field names and millisecond times — Cheng-Shun Chuang.

## 2026-12-03 — migration file
- On 2026-12-03 `GET /Feedback` on viva-dev returned 503 for approved feedback because `viva_student_feedback` was missing from the dev Supabase project. Rahil applied section 36 by hand in the SQL editor (from main `b369279`); /Feedback then returned 200.
- Added `database/migrations/2026-12-03-student-feedback.sql`: section 36 copied verbatim from `viva_schema.sql` (function, REVOKE/GRANT, `NOTIFY pgrst`), so other or rebuilt hosted databases have a file to apply. Branch `feat/student-feedback-migration`.
- `database/tests/student_feedback.integration.test.mjs` now applies the migration file after the full schema (rerun safety) and asserts the schema contains its body verbatim, so the two cannot drift. `docs/api/feedback-contract.md` links it.
- Verification: database tests 373 pass locally (PGlite), 2026-12-03. Test failed with ENOENT before the file existed. Not pushed, no PR, CI unverified. Nothing run against hosted Supabase from this branch.
- Dependency: apply the migration to any other hosted project (no deploy step runs SQL) — whoever holds SQL-editor access.
