# Pre-grade class (task 19.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An instructor starts preliminary AI grading for a whole exam with one button, without re-grading finished work and without exceeding ARC's limits.

**Architecture:** The button loops over the exam's submissions in the browser, reusing `GET /PreliminaryGrading` and `POST /StartPreliminaryGrading` (task 13.2) one submission at a time. No new route or SQL. The CS Launch grading worker already makes one ARC call at a time (1 replica, serial loop), which keeps it within ARC's per-user concurrency limit. It now waits and retries once when ARC answers 429 instead of failing the job.

**Tech Stack:** React + Vitest (frontend), Python + httpx + pytest (`services/grader`).

**Spec:** none written. Scope agreed in chat 2026-11-30: Rahil asked to "just dive in" and limited the button to instructors.

## Global Constraints

- Instructors only. The panel appears only where `createSubmissionReviewApi` has `approval: true`, which is false on the TA page.
- Start only submissions whose job is `null` or `failed`. `viva_grading_start` re-queues `done` jobs (a re-grade), so done, queued and running jobs are skipped.
- One request at a time, and stop when the page unmounts or the exam changes (AbortSignal).
- Synthetic test data only. Never log transcript text or the ARC key.

## Review Focus

1. A `done` job is never started again (pinned in Task 1's tests).
2. A 409 from start (no transcript, no rubric, grades approved) counts as "not ready" and does not stop the run (Task 1).
3. Other errors (403, 503) are counted, and the run continues (Task 1).
4. Leaving the page mid-run stops it without an unhandled rejection (Task 1, abort test).
5. A second 429 still fails the job with `arc_http_429`, so the lease (600 s) is not exceeded: 180 + 60 + 180 s plus posting (Task 2).

---

### Task 1: `preGradeClass` loop and panel

**Files:**
- Create: `frontend/src/lib/preGradeClass.ts`, `frontend/src/lib/preGradeClass.test.ts`
- Create: `frontend/src/components/PreGradeClassPanel.tsx`, `frontend/src/components/PreGradeClassPanel.test.tsx`
- Modify: `frontend/src/lib/submissionReview.ts` (`SubmissionReviewApi.preGrade?`), `frontend/src/lib/submissionReviewLiveApi.ts` (set it when `approval && client.post200`), `frontend/src/pages/InstructorSubmissionsPage.tsx` (render after `TaDriftPanel` when `api.preGrade` and rows are ready)

**Interfaces:**
- `type PreGradeApi = Required<Pick<SubmissionWorkspaceApi, 'startGrading' | 'gradingStatus'>>`
- `interface PreGradeCounts { started: number; skipped: number; notReady: number; failed: number }`
- `preGradeClass(ids: readonly string[], api: PreGradeApi, signal: AbortSignal, onProgress?: (done: number) => void): Promise<PreGradeCounts>`

- [ ] Tests: no job → started; failed → started; done/queued/running → skipped and `startGrading` not called; start 409 → notReady; status 503 → failed; calls are sequential; an aborted signal rejects with AbortError and makes no further calls.
- [ ] Implement, run `npx vitest run src/lib/preGradeClass.test.ts`.
- [ ] Panel tests (static markup): button text "Pre-grade class", count of submissions, a note that ARC grades one submission at a time.
- [ ] Wire `preGrade` and the page; run the full frontend suite, `npx tsc -b`, `npx oxlint`.

### Task 2: worker retries once after a 429

**Files:** `services/grader/worker.py` (`grade`), `services/grader/test_worker.py`, `services/grader/README.md`

- [ ] Tests: 429 then 200 → response, one `time.sleep(RATE_LIMIT_WAIT)` with value 60; 429 twice → `arc_http_429` and two calls; 500/401 are still not retried.
- [ ] Implement, run `uv run pytest -q`.
- [ ] Docs: grader README and `docs/api/grading-jobs-contract.md` get one line each.
