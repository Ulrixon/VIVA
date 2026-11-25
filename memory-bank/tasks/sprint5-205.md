# Sprint 5 20.5 — Review completed double-grading disagreements

## 2026-11-25

Instructors can open a ranked comparison from the selected exam’s submissions list. The API reuses the authorized agreement and double-grading reads and ranks the absolute difference in grader totals. It aligns scores, comments, intervals and checked citations by criterion, and only returns completed current pairs. The comparison protects unfinished pairs even for a supervising instructor.

2,462 frontend tests, 1,804 backend tests, and 308 database tests. PostgreSQL ranked known gaps of 9 and 0, denied foreign instructors/TAs and incomplete submissions, and removed citations invalidated by a speaker correction. Chromium showed the 3- and 1-point example pairs, both graders’ evidence, interval and citation seeking, and the empty state.

Implemented and verified locally with completed synthetic pairs. Deploy the additive migration and API for hosted use. Task 20.1 has no assignment control on this base; exam-wide grader assignment alone does not create the second grader for an individual submission.

The review-only browser entry is /previews/sprint5/grading-disagreements/. Production builds exclude its synthetic records.
