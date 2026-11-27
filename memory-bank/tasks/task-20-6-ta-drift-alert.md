# Task 20.6 — TA drift alert

## 2026-11-26 — Implementation (branch `feat/task-20-6-ta-drift-alert`, from main `bc425e0`)

Source requirement: proposal TA persona "wants to know when his scores drift from the professor's so he can correct early".

Decisions (user, 2026-11-26)
- Compare each side's own students: TA's mean per criterion over the submissions they scored vs the course instructors' (pooled) mean over theirs. Not paired double grading (nothing assigns second graders; 20.1 not built).
- Threshold fixed (no setting): alert when |gap| > 10% of the criterion's max points; minimum 3 scores on each side (both are my proposed values, accepted with "fixed default").
- Both see it: instructors every TA, a TA only themselves.
- Implementation calls (mine): counts every saved score (finished or not) so TAs can correct early; nothing stored, alert computed per read (clears when scores change); exactly 10% is not an alert; TAs shown to an instructor = TAs who scored the exam or are in `exam_graders`.

Built
- SQL section 35 (first written as 34; renumbered 2026-11-26 after 17.1 took 34) `viva_ta_drift_read(actor, exam)` at end of schema; header list now also names section 33. PT401/422/404/403 'TA drift is not permitted'. Returns counts and totals; service_role only.
- Backend: `controllers|services|repositories|schemas/ta_drift.py`, `GET /TaDrift` (any account role; SQL decides), route-guard matrix, `tests/test_ta_drift.py` (36).
- Frontend: `lib/taDrift.ts` (strict parser), `components/TaDriftPanel.tsx` (+css) on InstructorSubmissionsPage under the approval panel; `SubmissionReviewApi.taDrift` always set by the live API (GraderHome too); demo backend data for every demo exam.
- Docs: `docs/api/ta-drift-contract.md`, section in `docs/frontend/submission-video.md`.

Verification (2026-11-26, local)
| Check | Result |
| --- | --- |
| Database (PGlite) | 318 pass (8 new in `ta_drift.integration.test.mjs`) |
| Backend | 1,858 pass |
| Frontend | 2,518 pass; tsc, oxlint (one pre-existing warning in PreliminaryGrading.tsx), production + all-preview builds |
| Guards | 14 pass (7 scripts × 2). Note: `check-sprint5-review-build.mjs` needs `VIVA_SPRINT5_PREVIEW=true` in the preview build. |
| Chrome, demo backend | Exam "Graded oral exam": 1 alert, details open/close, Refresh; no page overflow at 375 px; only console error the favicon 404 |

Open
- Section 35 not on hosted: needs Anil's review, then SQL Editor, then backend deploy. Not tested against hosted data.
- TA view not checked in a browser (the demo signs in as an instructor); covered by component tests.
