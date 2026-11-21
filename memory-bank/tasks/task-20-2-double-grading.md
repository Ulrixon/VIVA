# Tasks 20.2 and 20.4 — Per-grader scores, blind double grading, permission and agreement tests (Anil Kommineni)

## 2026-11-21 — Implementation (branch `store-scores`, from main `0176b6e`, uncommitted)

Context
- Main `0176b6e` has audit-logs (#81), grader agreement 20.3 (#80, section 30) and citation-checker (#82, section 29).
- Before this task: `criterion_scores` was already unique per (submission, criterion, grader), and `viva_score_submit` already let a second grader (`submission_graders.is_second_grader = TRUE`) save without claiming. `GET /SubmissionWorkspace` returns only the caller's own scores, so blindness was permanent and nothing could show both graders.
- Nothing sets `is_second_grader = TRUE` yet (task 20.1, Wei-Ju Li, not built). Double grading can be shown only with seeded data until then.
- First attempt was on `feat/task-20-2-double-grading` and is kept in `git stash` (as section 30); this note describes the `store-scores` version.

What was built
- SQL section 30 (Rahil's grader agreement): new helper `viva_grader_finished(submission, grader)`, true when the grader scored every criterion of the exam (false with no rubric). `viva_grader_agreement` now pairs only graders who have both finished. Same signature.
- SQL section 31 `viva_double_grading_read(actor, submission)` for `GET /DoubleGrading`: criteria plus every `submission_graders` row with role main/second, `finished`, `hidden`, scores (points, decision, comment, ai_suggestion_id, updated_at) and intervals. PT401/422/404/403. Read-only, no audit row, service_role only.
- Backend: `controllers|services|repositories|schemas/double_grading.py`, route in `app.py`, route-guard matrix (ANY account role; SQL decides). The service refuses inconsistent replies (other grader's scores shown too early, wrong caller, two main graders, scores above maximum, `finished` not matching scores, bad intervals).
- Docs: `docs/api/double-grading-contract.md` (new); `docs/api/grader-agreement-contract.md` "Which scores count" and an example note.
- No frontend change. Task 20.5 (Cheng-Shun Chuang) builds the view on this route.

Decisions (implementation calls by the assistant at the user's request to proceed; not yet team-confirmed)
- "Both graders have submitted" = every listed grader scored every criterion. Reason: there is no submit action; adding one needs a schema column and UI.
- Who may read: instructors of the course always (they settle disagreements); a TA only if they are a grader of that submission. An `exam_graders` row alone is not enough. Reason: 20.4 acceptance criterion "a TA who is not assigned to a submission gets 403".
- Blindness applies to any caller who is a grader of the submission, including an instructor who is the main grader.
- Hidden graders still show name, role and `finished`, so a grader can see the other has not finished. Only scores, comments and intervals are hidden.
- Changed Rahil's 20.3 SQL and DB test (moved helper into section 30; submission B in his DB test now scores both criteria; new partial submission). Needs Rahil Desai's review.

Test changes in teammates' files
- `backend/tests/test_grader_agreement.py`: schema slice now ends at the "-- 31." header.
- `database/tests/grader_agreement.integration.test.mjs`: fixture and expected pairs (above); new test "leaves out a submission until both graders have finished (task 20.4)"; rerun comment.

Verification (2026-11-21, local only)
| Check | Result |
| --- | --- |
| Database tests (PGlite) | 282 pass (19 in new `double_grading.integration.test.mjs`, 1 new in grader agreement) |
| Backend tests | 1,626 pass (36 in new `test_double_grading.py`) |
| Frontend | not changed |

Not done / open
- Commit, push, PR (user runs them). Reviewers: Rahil Desai (section 30 change), Cheng-Shun Chuang (20.5 consumer).
- Hosted: apply section 30 again, then section 31. Not applied; no hosted check.
- Task 20.1 assignment route is still missing.
- Cited segments of an accepted AI suggestion are not returned (20.5 needs them).
- Open: whether double grading should block approval (12.4).
