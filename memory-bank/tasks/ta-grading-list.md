# TA grading list — exams a TA is assigned to, at /grader/submissions (Anil Kommineni)

## 2026-11-22 — Implementation (uncommitted, on branch `store-scores` after commit `e1af77b`)

Context
- User assigned a TA to an exam (exam settings, `exam_graders`) and the exam did not appear for the TA.
- Cause (fact): no TA screen listed exams. `/grader/submissions` was only a submission-ID box (`SubmissionDetailsPage`); `/instructor/submissions` loads only `course_role = 'instructor'` courses; TA is a course role, so a TA account is normally `student` and lands on My Exams (`exam_assignments`).
- Backend already supported it: `viva_exam_list_visible` returns a TA only exams with an `exam_graders` row; `viva_class_submissions_list` uses `viva_submission_staff_access` (exam_graders).

What was built (frontend only)
- `lib/instructorCourses.ts`: `loadTaCourses` (same enrollments query with `course_role = 'ta'`).
- `lib/submissionReviewLiveApi.ts`: optional `approval` flag (default true); false leaves grade approval out.
- `pages/InstructorSubmissionsPage.tsx`: `basePath` prop (default `/instructor/submissions`), eyebrow "Grader workspace" for the grader path.
- `pages/GraderHome.tsx` (new): TA courses → exam picker → class list → workspace, at `/grader/submissions[/:id]`; no approval panel.
- `App.tsx`: grader routes use `GraderHome`; for a `student` account, a "Grading" sidebar link appears only if it has TA enrollments.
- `SubmissionDetailsPage.tsx` is no longer routed (kept; its tests still pass).

Decisions (assistant, at the user's "proceed"; not team-confirmed)
- Reuse the instructor list page rather than a new TA page. Reason: same API and states; less code.
- No backend/SQL change.

Verification (2026-11-22, local)
- Frontend: 2,430 tests pass (new: TA course query, approval omitted, grader base path, student nav link); oxlint, `tsc -b`, production build pass.
- Not verified: browser walkthrough, hosted.

## 2026-11-22 — Follow-up (user: "Proceed")
- Deleted `pages/SubmissionDetailsPage.tsx`, `.css`, `.test.tsx` (unrouted; the grader page has the ID picker). Its `SubmissionOpenForm` tests moved to `components/SubmissionOpenForm.test.tsx`. The deleted CSS loaded only with that lazy page, so the instructor page's look is unchanged.
- `InstructorNavigation` gains an optional "Grading (TA)" link; `App.tsx` shows it when an instructor account has TA enrollments.
- Start page: `startPathFor` (`lib/roles.ts`). A student account that is a TA and has no student enrollment starts on `/grader/submissions`; otherwise the account home. The catch-all route waits for the course-role read for student accounts; a failed read falls back to the usual home with no Grading link.
- `docs/frontend/grading-workspace.md` file table updated.
- Verification: frontend 2,433 tests pass; oxlint and production build pass. No browser walkthrough.
- Decision (assistant): "takes no course" = no `course_role = 'student'` enrollment (roster upload creates one), not "no visible exams". Reason: one cheap query, no exam reads.

Open
- Second-grader-only TAs still cannot see the exam (needs `exam_graders`; see task-20-2 note, access gap).
- Roster upload of a user who is already TA in that course keeps `ta` (ON CONFLICT DO NOTHING), so the exam never shows in their My Exams; not reported to the instructor.
