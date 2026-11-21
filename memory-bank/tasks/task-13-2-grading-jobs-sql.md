# Task 13.2 slice B dependency — grading job SQL and AI-grading audit rows (Anil Kommineni)

## 2026-11-21 — Section 29, uncommitted on `main`
- Context: user asked to finish 12.5's audit coverage for approval and AI grading. Approval audit (`grades.approved`) already exists on Wei-Ju's unmerged `origin/feat/task-12-4-grade-approval` (section 28, `viva_grade_approve`); nothing added for it here. AI grading needed the grading-job SQL that Rahil's 13.2 slice B was blocked on.
- Built schema section 29 (numbered after Wei-Ju's 28): table `grading_jobs` (one per submission; queued/running/done/failed; reason; attempts; lease) and `viva_grading_start`, `viva_grading_status`, `viva_grading_claim`, `viva_grading_complete`, `viva_grading_fail` (+ helpers `viva_grading_access`, `viva_grading_job_json`). Audit actions `ai_grading.started|claimed|completed|failed|gave_up`. Contract for Rahil: `docs/api/grading-jobs-contract.md`.
- Decisions (Anil Kommineni, schema owner, 2026-11-21): job status readable by graders only, not the owning student (reason: suggestions are grader-only); complete re-checks that supported citations are student segments of the submission with the submission row locked (reason: final guard against a swap between 13.3's check and the save); `ai_grading.` prefix (reason: section 21 already uses `grading.claimed`); default lease 600 s (covers the ~385 s worst case).
- Adopted Rahil's interim rules: duplicate start returns the existing job; only failed jobs restart; old suggestion rows kept.
- `database/tests/submit_exam.integration.test.mjs`: `endsWith` → `includes`, identical to Wei-Ju's change on the 12.4 branch, so later sections can follow 27.
- Tests: database 243 (21 new in `grading_jobs.integration.test.mjs`), backend 1383. Not applied to local or hosted Supabase. No routes (slice B, Rahil) and no 13.3 checker yet.
- Merge note: Wei-Ju's section 28 and this section 29 both append at the end of `viva_schema.sql`; merging one after the other will conflict there. Keep 28 before 29.
- Open: supported-with-no-citations rule (13.3); revalidating citations after a later speaker swap.
