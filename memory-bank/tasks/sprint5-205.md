# Sprint 5 20.5 — Review completed double-grading disagreements

## 2026-11-25

Instructors can open a ranked comparison from the selected exam’s submissions list. The API reuses the authorized agreement and double-grading reads and ranks the absolute difference in grader totals. It aligns scores, comments, intervals and checked citations by criterion, and only returns completed current pairs. The comparison protects unfinished pairs even for a supervising instructor.

2,462 frontend tests, 1,804 backend tests, and 308 database tests. PostgreSQL ranked known gaps of 9 and 0, denied foreign instructors/TAs and incomplete submissions, and removed citations invalidated by a speaker correction. Chromium showed the 3- and 1-point example pairs, both graders’ evidence, interval and citation seeking, and the empty state.

Implemented and verified locally with completed synthetic pairs. Deploy the additive migration and API for hosted use. Task 20.1 has no assignment control on this base; exam-wide grader assignment alone does not create the second grader for an individual submission.

The review-only browser entry is /previews/sprint5/grading-disagreements/. Production builds exclude its synthetic records.

The hosted Pages example returned the complete sample MP4 for byte-range requests. Chromium could read the duration but reported a seekable range of 0–0. The review page now buffers its small synthetic clip in a revocable object URL for evidence seeking. The authenticated player continues to read the signed recording directly. Chromium then verified both evidence jumps on a static server reproducing the complete-file HTTP 200 response.

Chromium also sought to both evidence marks on the deployed PR preview. Running only the disagreement SQL test initially revealed a dependency on a preceding test's scores. Its own transaction now sets both example totals. The strict standalone run passed with gaps of 9 and 0 and the incomplete-pair access denial.

## 2026-11-26 — PR #99 merge with main

Merged main at `0b20885`. The live instructor client now exposes disagreement review alongside Canvas downloads and TA drift. Both review panels retain their own reader and user/exam scope. The database and API suites exercise ranked completed pairs, incomplete-pair denial and authorization.

2550 frontend tests and a production build passed. The full backend and database suites passed 1877 and 337 tests respectively.
