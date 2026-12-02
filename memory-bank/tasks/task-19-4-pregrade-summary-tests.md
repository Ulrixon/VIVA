# Task 19.4 — Tests for automatic pre-grading and summaries (Anil Kommineni)

## 2026-12-02 — Tests added on main `1d25cb1` (uncommitted; the user commits)

Sheet scope: "duplicate jobs, unscored criteria, fake citations in the summary". Optional reach task.

What exists on main (facts)
- 19.1 (#114, Rahil): **Pre-grade class** button (`frontend/src/lib/preGradeClass.ts`) loops the exam's submissions, starts only no-job/failed ones; grader worker retries one ARC 429. No automatic queueing when a submission reaches Ready for Grading.
- 19.3 (#98, Chen): `grading_summary_drafts` + `viva_summary_review` (accept/discard). Drafts are plain text with **no citations**; the 19.2 producer is not built. Before this task there were no database tests for `viva_summary_review`.
- Missing criteria in an AI reply were already covered: backend `test_missing_duplicate_or_unknown_criterion_fails`, DB "rejects a malformed suggestion list".

Added
- `database/tests/grading_jobs.integration.test.mjs`: describe "pre-grade class (task 19.4)", 4 tests — second class-wide run makes no duplicate jobs/audit rows/claims; a run during grading leaves the running job alone; a reply missing a criterion saves nothing and the job keeps running; an all-failed reply saves failed suggestions with no score or citations.
- `database/tests/summary_review.integration.test.mjs` (new, 19 tests): privileges, read (newest draft only, hidden after decision or approval), accept exact/edited text, discard keeps comment, audit row; duplicate/stale decisions (decided once, older draft, comment changed meanwhile, approved exam, no draft) → PT409; PT403/401/404/422 refusals; refusals save nothing; draft text CHECK.
- `frontend/src/lib/preGradeClass.test.ts`: 2 tests — a second run skips what the first queued and a duplicate ID starts once; a job restarts only after failing.

Verification (2026-12-02, local)
| Check | Result |
| --- | --- |
| Database tests | 373 pass |
| Frontend `preGradeClass.test.ts` | 7 pass; `tsc -b` and `oxlint` clean |
| Backend | not changed |

Not covered (blocked)
- Fake citations in a summary: drafts have no citation field until 19.2 defines one.
- Automatic queueing on Ready for Grading: not built (19.1 shipped the button only).

Recommendation
- When 19.2 adds summary citations, reuse the citation checker (13.3) and add the fake/foreign/examiner cases to `summary_review.integration.test.mjs`.
