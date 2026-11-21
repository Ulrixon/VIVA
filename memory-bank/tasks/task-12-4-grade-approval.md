# Task 12.4 — Instructor approves final grades, AI task continuity

## 2026-11-20 — Implementation (branch `feat/task-12-4-grade-approval`, uncommitted)

Context
- Branch created from origin/main `c11dd5c` (PR #64 11.8 and PR #71 13.1 merged). 12.3 + voice grading are not on main yet: PRs #72/#73 were stacked and merged into their base branches after #64 merged, so the user opened PR #74 (`feat/task-12-3-score-controls` → main) to bring them in. This branch does not depend on #74.
- Before this task nothing wrote `grade_approvals` or set status `approved` (export contract said so). Nothing sets status `graded` either.

What was built
- SQL section 28 (end of `database/viva_schema.sql`): `viva_grade_approval_state` (helper), `viva_grade_approval_access` (shared checks, optional exam row lock), `viva_grade_approval_read`, `viva_grade_approve`. Service-role only, SECURITY INVOKER, empty search_path. Change history entry dated 2026-11-20.
- Approval rules (proposed, need Anil's review — he is schema owner): instructor of the course only; all or nothing (every active submission of an actively rostered student needs a main grader with every criterion scored; no rubric = incomplete); at least one submission; once per exam, no undo; does not require status `graded`. Approve writes `grade_approvals`, sets listed submissions to `approved`, writes audit `grades.approved` with per-submission totals. Locks exam row then active submissions (score save locks the submission before checking approval).
- Backend: `GET /GradeApproval?exam_id=`, `POST /ApproveGrades {exam_id}` (instructor account role; body read after auth). Controller/service/repository/schema files named `grade_approval.py`. 409 codes `already_approved`, `grades_incomplete`, `nothing_to_approve`. Service refuses replies whose `complete` flags do not add up, or an approve reply that is not approved.
- Frontend: `lib/gradeApproval.ts` (strict parser, `canApprove`, counts, API), `components/GradeApprovalPanel.tsx` (+css) on the instructor submissions list view under the exam heading. `SubmissionReviewApi.approval` is optional; the live API adds it when the client has `post200`. Confirmation before approve; after any approve attempt the class list reloads; on error the panel reloads state (API client does not expose the 409 `code`, so the message is generic and the reloaded state shows the truth).
- Demo backend: new exam 504 "Graded oral exam" (5 rostered, 4 fully scored submissions 31–34) can be approved in-tab; exam 501 shows unfinished grading. Demo results table `DEMO_RESULTS` is separate from 12.3's demo scores (localStorage), which are not on main.
- Docs: `docs/api/grade-approval-contract.md` (new), note in `docs/api/grade-export-contract.md`, "Final grades — task 12.4" section in `docs/frontend/submission-video.md`.

Test change in a teammate's file
- `database/tests/submit_exam.integration.test.mjs` asserted the schema file *ends with* `migrations/2026-11-11-submit-exam.sql`. Changed to *includes* (one line + comment) so section 28 can follow section 27 in number order. Putting section 28 before 27 broke `backend/tests/test_student_exams.py`, which slices section 26 up to the "-- 27." header.

Verification (2026-11-20, local only)
| Check | Result |
| --- | --- |
| Database tests (PGlite) | 226 pass (12 new in `grade_approval.integration.test.mjs`, incl. export after approval and score save refused after approval) |
| Backend tests | 1,425 pass (new `test_grade_approval.py`; route guards list both routes as instructor-only) |
| Frontend tests | 2,254 pass (new `gradeApproval.test.ts`, `GradeApprovalPanel.test.tsx`, demo + live wiring tests) |
| tsc, oxlint, production + all-preview builds, 12 guards | Pass |
| Real Chrome on dev server, demo backend | 501: 4 unfinished listed, Approve disabled, Review work opens workspace; 504: confirm (focus on Cancel), Cancel changes nothing, approve → Approved badge, approver/time, final scores, class list shows Approved; no overflow at 375 px; only console error is the pre-existing favicon 404 |

Not done / open
- Commit, push, PR (user runs them).
- Section 28 is not on the hosted database. Needs Anil's review of the rules, then someone with approval runs section 28 alone in the SQL Editor, then backend deploy. No hosted check was made.
- Open: reopening approved grades; whether 20.2 double grading should block approval; `final_comment` still has no writer; export button is 15.3 (now unblocked once section 28 is live).
