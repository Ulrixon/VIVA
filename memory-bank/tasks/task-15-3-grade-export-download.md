# Task 15.3 — Export button and CSV download, AI task continuity

## 2026-11-20 — Implementation (branch `feat/task-15-3-grade-export-download`, uncommitted)

Context
- Branched from `feat/task-12-4-grade-approval` (`e3ae3e5`, open as PR #75), because export needs an approved exam and the buttons live in 12.4's Final grades panel. Backend `GET /ExportGrades` (task 15.2, Anil) already on main; no backend or SQL change in this task.
- Stacked-PR lesson from #72/#73: open this PR against `main` (diff shows 12.4 commits until #75 merges) or retarget to main right after #75 merges.

What was built
- `authenticatedApiClient.ts`: new `AuthenticatedFileClient.getCsv` (GET, `Accept: text/csv`, needs 200 and a `text/csv` Content-Type, returns the raw bytes as a Blob so the comments file keeps its BOM). The real client now returns `AuthenticatedUploadClient & AuthenticatedFileClient`.
- `lib/gradeExport.ts`: `createGradeExportApi`, `checkExport` (non-empty, ≤5 MB, header line per layout), `exportFilename` (`viva-exam-<id>-<format>.csv`, since CORS hides Content-Disposition), `saveFile` (temporary link, object URL revoked after 30 s), `exportErrorMessage`.
- `components/GradeExportControls.tsx`: "Export Canvas CSV" / "Export comments CSV" with Canvas import hint and result message; shown in the approved view of `GradeApprovalPanel` (new `exportApi` prop, `exportControls` slot in `GradeApprovalSummary`). Not-approved view shows "Export to Canvas becomes available after you approve the final grades."
- `SubmissionReviewApi.gradeExport` optional; live API adds it when the client has `getCsv`; demo backend builds both CSV layouts in the browser for approved demo exams (409 before approval).
- Docs: `docs/api/grade-export-contract.md` "Not covered" note, export paragraph in `docs/frontend/submission-video.md`.

Verification (2026-11-20, local only)
| Check | Result |
| --- | --- |
| Frontend tests | 2,269 pass (new `gradeExport.test.ts`, `GradeExportControls.test.tsx`, client CSV, demo + live wiring) |
| tsc, oxlint, production + all-preview builds, 12 guards | Pass |
| Real Chrome, demo backend | Before approval: hint, no buttons. After approval: both downloads saved as `viva-exam-504-canvas.csv` (no BOM) and `viva-exam-504-comments.csv` (BOM), content matches backend layout, "Downloaded …" message; no overflow at 375 px; no console errors besides favicon |

Not done / open
- Commit, push, PR (user).
- Real end-to-end export needs schema section 28 (12.4) on the hosted DB plus backend deploy; not checked against hosted. Whether hosted has section 20 `viva_grade_export` is still unconfirmed.
- `final_comment` has no writer yet, so the comments file's Comment column is empty.

## 2026-11-25 — Merge main into PR #76

- Fact: approvals on #76 were auto-dismissed 5 times ("The merge-base changed after approval") because #75 (12.4) merged into main and the #76 branch was not updated. Main then gained PRs #82–#89 and conflicted in `authenticatedApiClient.ts` and `submissionReviewLiveApi.ts`.
- Resolution: main added `readErrorCode` as the 7th `send()` argument (for `postCoded`/`putCoded`), the same slot 15.3 used for `csv`. `csv` is now the 8th argument and `getCsv` passes `200, false, true`. Kept main's `approval?: boolean` service flag (TAs) and added `Partial<AuthenticatedFileClient>` to the client type.
- Verification (local): frontend 2,475 tests, tsc, oxlint, production + all-preview builds, 12 guards; backend 1,791; database 307. No browser check after the merge.
