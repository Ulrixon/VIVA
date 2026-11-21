# Task 13.2 — ARC grading, slice C: button and banner (Rahil Desai)

## 2026-11-20 — slice C on `feat/arc-grading-ui`, PR #79 (open)
- Frontend only. `SubmissionWorkspaceApi` gains optional `startGrading(submissionId)` and `gradingStatus(submissionId)` returning `{ jobId, state, reason }`. The real client has neither method, so the button stays hidden on real routes until slice B adds them; the demo client fakes a job (Synthetic Student 03 reaches done, 04 fails with `arc_timeout`).
- `frontend/src/lib/preliminaryGrading.ts` (`watchGradingJob`) polls every 5 s only while queued or running, stops on unmount, submission change or a read error, and calls `refreshCriterionEvidence` once when it sees a job finish. One mount line in `GradingWorkspace.tsx`. Guide: `docs/frontend/grading-workspace.md`.
- Decision (Rahil Desai, 2026-11-20): mounted but hidden, the `submitScore`/`evidenceApi` pattern, rather than preview-only.
- Interim frontend contract: the slice A design (PR #77) defines no public job states, so the states come from the 13.2 task note's job table (queued/running/done/failed); a failed job's reason is free text, with plain sentences for the slice A codes. Slice B must confirm or change it.
- Tests: frontend 2381 passed; oxlint, `tsc -b` and build pass locally. Browser preview checked with synthetic data.
- Open decision: who may read job status — interim: the `/IndividualSubmission` rule (backend).
- Open decision: may a failed or finished job run again — interim: a duplicate start returns the existing job; a failed job may restart; the banner offers no restart after done.
- Open decision: which reason codes the status route exposes (slice A worker codes, `check_reply` and 13.3 rejections) — interim: shown as-is.
- Dependency: slice B start/status routes — Rahil, blocked on Anil Kommineni's grading-job SQL and 13.3.
