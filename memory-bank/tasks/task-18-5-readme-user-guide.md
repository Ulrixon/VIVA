# Task 18.5 — README and short user guide (Anil Kommineni)

Ownership: swapped with Rahil Desai on 2026-12-02 (Anil 18.5, Rahil 18.7 design doc).

## 2026-12-02 — Draft on main `1d25cb1` (uncommitted; the user commits)

Changed
- `README.md` rewritten: what VIVA does, dev URLs, features table, "Not finished yet", architecture as built (WhisperX and ARC grader on CS Launch, not AssemblyAI/Queues), current repository tree, getting-started table, hosted-change rules (SQL by hand, backend auto-deploy and pinned packages, secrets), grouped docs index. Removed the dated status banners.
- `docs/user-guide.md` (new): accounts and roles; instructor steps 1–10 (course and TAs, exam, roster CSV, submissions, AI pre-grading, grading, approval, Canvas export, drift/disagreements, dashboard); TA; student (take exam, feedback); admin; keyboard shortcuts; troubleshooting.
- `worker/README.md`: marked superseded by `services/transcriber` and `services/grader`.

How facts were checked
- Labels and flows read from frontend source (navigation, Courses, builder docs, GradingScoreControls/SCORE_SHORTCUTS, GradeApprovalPanel, GradeExportControls, SummaryReviewPanel, TaDriftPanel, StudentExamsPage, StudentFeedbackPage, REVIEW_STATUS_LABELS) and backend routes. All relative links resolve.
- Not built, stated as such: `/ExamStatistics` endpoint (17.2), chair section data, 19.2 summary producer, automatic pre-grading, 20.1 second-grader assignment UI, real Canvas import check (15.4).
- Resubmission depends on `exams.allow_multiple_attempts` (upload contract T4); the guide says so.

Not done
- No click-through on the hosted app (needs the E2E account passwords); screenshots not added.

Recommendation
- Walk each role's steps on viva-dev with the E2E accounts before the final presentation and fix any label drift.
