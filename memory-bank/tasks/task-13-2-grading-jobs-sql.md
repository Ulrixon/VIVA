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

## 2026-11-21 — 13.3 citation checker and 13.4 tests (on `audit-logs`, uncommitted)
- `backend/src/llm/citations.py`: `check_citations(suggestions, segments)` turns 13.1's `Suggestion`s into `supported`/`unsupported`/`failed`; `failure_reason` (all failed → `viva_grading_fail`); `to_payload` (→ `viva_grading_complete`). Reason codes: `unknown_segment` (fake or another submission's), `not_student_segment` (examiner/unknown), `duplicate_segment`, `no_evidence`.
- Decision (Anil Kommineni, 2026-11-21): no citations with a score above 0 is `unsupported` (`no_evidence`). Reason: an AI score must point to student speech; a 0 with "no evidence" is allowed. Settles the open item above.
- `backend/tests/test_citations.py` (13.4): 17 tests, including fake IDs, other submissions, examiner and unknown segments, swaps, and an end-to-end run through `check_reply`. Backend 1465 pass.
- Usage for Rahil's `/result` route: `docs/api/grading-jobs-contract.md`, "Citation checker". Segments must be re-read at `/result` time.
- Not stored: the unsupported reason (no column). Open whether 13.5 needs it.

## 2026-11-21 — 13.2 slice B routes built (Anil Kommineni, at the user's request; on `audit-logs`, uncommitted)
- Rahil Desai owns 13.2; the user asked Anil's session to build slice B. Followed Rahil's slice A design (thin worker, `/next` `{job_id, request}` or 204, `/result` `{job_id, response|error}`, 4xx = no retry) and slice C's `GradingJob`.
- SQL: new `viva_grading_payload(job_id)` shared by claim and `/result` (current speakers at result time); claim returns it with `state`.
- Backend: `controllers|services|repositories|schemas/grading_jobs.py`; `POST /StartPreliminaryGrading`, `GET /PreliminaryGrading`, `POST /internal/grading/next|result`. `core/worker_auth.py` now has `worker_guard(name)`; `require_grading_worker` reads `GRADING_WORKER_SECRET` (documented in backend README and `.dev.vars.example`). Route-guard matrix updated.
- Frontend: real `createSubmissionWorkspaceApi` has `startGrading`/`gradingStatus` when the client can post, so the Start button now shows on real instructor/TA pages; banner texts for API and check_reply codes; `Object.hasOwn` guard in `reasonText`.
- Tests: database 256, backend 1531 (44 in `test_grading_jobs.py`), frontend 2424; tsc, oxlint, build pass. Not run against local Supabase, ARC or hosted.
- Not done: secrets on Cloudflare / Kubernetes, grader image workflow and Deployment (Rahil's go-ahead), hosted SQL.
