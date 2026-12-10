# Project-wide documentation handoff — December 10, 2026

## Basis of this update

Fetched `main` at `9d1271f` (PR #119). Reconciled shared memory and the repository READMEs with registered routes, schema, worker code, deployment workflows and recorded dev checks. The root [LICENSE](../../LICENSE) contains the MIT License and its 2026 copyright notice for Cheng-Shun Chuang.

## Source and observed deployment

| Evidence | Date | Result |
| --- | --- | --- |
| Browser walkthrough of the three expo sign-in links | Dec 9 | The student link opened My Exams and a saved receipt. The TA link opened an assigned exam and grading workspace with transcript playback controls. The instructor link opened the exam list and class submissions. All used the same synthetic exam. |
| Development API health | Dec 10 | The health endpoint returned `ok`, version `aa37f9a`. This is the last backend-changing commit included in `9d1271f`. |
| Instructor dashboard and student feedback | Dec 10 | On the shared dev site the instructor dashboard displayed aggregate statistics and a score distribution. The student demo showed **Grading in progress** for the same exam. The approved-feedback view was not exercised in this check. |
| Published API contract | Dec 10 | The live OpenAPI document includes exam statistics, feedback, draft-summary start/status and summary review. No ARC job was queued during this check. |
| GitHub Actions for the merge commit | Dec 10 check | Successful [database tests](https://github.com/Ulrixon/VIVA/actions/runs/48219119460), [frontend deployment](https://github.com/Ulrixon/VIVA/actions/runs/48219119501), [backend deployment](https://github.com/Ulrixon/VIVA/actions/runs/48219119380) and [grader image build](https://github.com/Ulrixon/VIVA/actions/runs/48219119417). |
| Feedback SQL | Dec 3 record | The [feedback contract](../../docs/api/feedback-contract.md) records manual application of the section 36 migration to dev. Older feedback errors predate that record. |

## Local verification on the synced revision

The frontend suite passed 2,619 tests, the backend 2,015, the PGlite database suite 386, the database Python suite 20, the grader 44, the transcriber 33 and the two evaluation suites 28. One additional transcriber integration test skipped because FFmpeg and ffprobe were unavailable. The frontend production build and lint completed; lint reported an existing React purity warning. Playwright type-checking and discovery succeeded. The hosted E2E scenario creates and approves an exam and was not run for this documentation change.

## Confirmed decisions

- Keep walkthroughs and operating commands in the project and component READMEs. Reserve the shared memory summaries for project-wide changes. Retain the dated details of earlier work under historical sections, in [task notes](./), or in Git history. Reason: documentation should describe the integrated application while allowing older PR and verification evidence to be traced.
- Treat a merged feature, a published image, an installed SQL section and a successful user flow as separate observations. Each can change independently.

## Remaining checks

PR #119 implements draft generation, including schema section 37, API routes and the grading worker. Check the installed schema and CS Launch rollout before asserting live draft generation. The database schema and Kubernetes deployments have separate release procedures. The chair comparison still needs live cross-section authorization and data. The existing Canvas export and mock evaluation do not verify importing the CSV into a live VT Canvas course or measuring outcomes across a class.
