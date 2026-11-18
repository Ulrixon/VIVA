# PR #64 — Task 11.8 grader intervals, AI task continuity

## 2026-11-18 — Main synchronization

- User asked to bring the earlier task branches up to date with main. Fetched main `a38f544` (PRs #62, #63, #65 11.6, #66, #68, #69, #70 merged since `effe72b`).
- Merged main into `feat/task-11-8-grader-intervals` with `--no-commit` (the user commits and pushes). `GradingWorkspace.tsx` merged automatically: 11.6's playback clock, transcript and citation context kept; 11.8's `actorId`, `GraderIntervalsPanel` tab wrapper and height rule kept.
- Conflicts were only in docs and memory files. Docs: kept 11.6's paragraph and the 11.8 section. Memory: followed main's new rule (README): per-task notes live in `memory-bank/tasks/`; the 11.8 checkpoints were moved here verbatim from the three shared files.
- Fix after merge: `GraderIntervalsPanel.test.tsx` context gained 11.6's new required fields.
- Checks on the merged tree: 2,228 frontend tests, 1,329 backend tests, tsc, oxlint, production + all-preview builds, 12 guards. Real Chrome on the dev server (synthetic preview): end-before-start refused, interval added, 11.6 "Current" row follows the video, reload keeps time and note, seek works, transcript tab still has rows; tab heights 477/429/669 px at 1366×768/1280×720/375×800; no horizontal overflow; no page errors.
- Not done: commit/push (user), PR #64 CI read-back. PR #67 (11.7, Cheng-Shun) is open and also changes the workspace; expect a later merge there.

## History moved from shared files

### From `active-context.md`

## 2026-11-11 — Task 11.8: graders mark their own video intervals

- Branch `feat/task-11-8-grader-intervals` from main `effe72b` (includes 11.5 PR #59). Frontend only; no schema, backend or hosted changes.
- UI: Mark start / Mark end (and Cancel) on the tab row under the video, using the workspace context's `getCurrentTime`; new intervals link to the selected criterion. The lower right panel is now two tabs, Transcript and "My intervals (n)"; the transcript stays mounted. First tried a separate panel and a separate bar row; both squeezed the transcript/video at 1366×768–900, so the tab row layout was chosen.
- Storage: `localStorage` key `viva:grader-intervals:v1:<actorId>:<submissionId>`, saved in the event handlers on every change (not in an effect; oxlint flags setState in effects). Corrupt data, unknown criteria and blocked storage are handled. `GradingWorkspace` got an `actorId` prop, passed by both pages.
- For 12.2: `toIntervalPayload`, `loadIntervalDraft`, `clearIntervalDraft` in `frontend/src/lib/graderIntervals.ts`; proposed `intervals` field in `docs/api/submit-score-contract.md`.
- Demo: the instructor mock backend now has `workspace.load` (two-criterion synthetic rubric), so `/previews/submission-video/#overview` opens the full grading workspace instead of the old work-details view. The dead `SubmissionWorkDetails` fallback in `InstructorSubmissionsPage` was removed.
- User found the tabs too small in the preview (the preview header pushes the workspace to its 420px minimum). Changed 11.5's height rule in `GradingWorkspace.tsx`: if the first screen leaves under 560px, the workspace uses min(window − 24, 760)px and the page scrolls. Tabs now ~390–440px at 1280×720 to 1440×900.
- Browser checks used the installed Chrome (`channel: 'chrome'`); Playwright's Chromium cannot play the H.264 demo MP4s. Scripts in the session scratchpad only.

### From `progress.md`

## 2026-11-11 — Task 11.8 grader intervals (branch `feat/task-11-8-grader-intervals`, uncommitted)

| Check | Result |
| --- | --- |
| Frontend tests | 2,104 pass (22 new: `graderIntervals`, `GraderIntervalsPanel`, mock workspace) |
| tsc, oxlint | Clean |
| Production + all-preview builds, 12 guards | Pass |
| Real Chrome on the preview build (synthetic) | Mark, refuse end-before-start, reload keeps times/criterion/note, click seeks, other submission empty, delete persists, transcript kept on tab switch, no page errors, no overflow at 375 px |

Pending: commit/PR; 12.2 (Rahil) to send the draft with /SubmitScore; server read-back.

### From `decisions-and-open-questions.md`

## 2026-11-11 — Task 11.8 marked intervals saved through /SubmitScore

- Decision (user, Wei-Ju): marked intervals are saved by `POST /SubmitScore` (task 12.2, Rahil), not a separate 11.8 endpoint. Reason: 12.2's task text already covers "marked intervals"; avoids two write paths into `grader_intervals`.
- Consequence: until 12.2 ships, marks live only in the grader's browser (`localStorage`, per grader and submission), so the 11.8 "reload and show saved times" check passes in the same browser only.
- Proposed (Rahil to confirm): `intervals` field = the grader's whole set for the submission, server replaces that grader's rows in the same transaction. Details in `docs/api/submit-score-contract.md`.
- Open: reading saved intervals back from the server (e.g. in `/SubmissionWorkspace`) after 12.2.
