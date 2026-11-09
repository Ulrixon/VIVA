# Grading workspace — task 11.5

The submission details screen keeps saved rubric definitions on the left, with the existing Video.js player and transcript on the right. The student, exam, upload time and submission status remain above the split view. The written-report controls remain below it.

## Open the workspace

1. Sign in as an instructor. Choose **Submissions** in the left sidebar (`/instructor/submissions`).
2. Choose an exam, then **Review work** on a submitted student's row. The route is `/instructor/submissions/:submissionId`. The back link preserves the exam, status filter and search.
3. An assigned course TA can open `/grader/submissions`, enter a supplied submission ID, and open the same workspace. TA is a course role; the account's global role may be `student`. The backend checks the assignment. **Choose another submission** returns to the ID picker.

Use the application's configured Supabase/API connection for normal review. There is no synthetic-data fallback on either authenticated workspace route. Existing isolated task-11.4 video recovery and class-preview pages remain separate demonstrations.

## Data and authorization

- `createSubmissionWorkspaceApi` uses the existing authenticated API client for **`GET /SubmissionWorkspace?submission_id=…`**. It loads the saved exam title, rubric criteria/levels and stored transcript. The backend reuses `viva_submission_read` and the grader-only `viva_submission_staff_access` helper before reading definitions or segments. An owning student's video access does not grant grading access.
- The [workspace read contract](../api/submission-workspace-contract.md) uses existing database fields and the saved-exam rubric types. IDs remain decimal strings; times are milliseconds. Student/Examiner/Unknown labels come from stored mapped roles. The frontend does not inspect raw pyannote speaker labels or implement transcription-provider logic.
- `SubmissionWorkDetails` still shares its initial **`GET /IndividualSubmission`** response between video, submission context and report controls. The existing player renews signed links through that endpoint and retains its position, speed and paused/playing state. Refreshing the transcript does not renew or recreate the player.
- Processing, pending, failed, unavailable and empty transcripts have explicit messages. **Refresh transcript** only reloads saved results. It does not start or retry transcription. Empty rubrics remain empty. Access denial clears workspace data and media; loading and failures leave the back link and main navigation available.

This implementation adds the backend read route but does **not** deploy it. The normal API must deploy this branch's backend together with the frontend. It uses existing schema section 18 for submission authorization and the existing rubric/transcript tables; no new SQL migration is required by this task. Populated transcripts still depend on the team's existing transcription pipeline and its schema/runtime configuration. Hosted API, R2 playback and real instructor/TA walkthroughs must be verified after deployment; intercepted browser fixtures do not establish hosted completion.

## Layout and extension points

At desktop widths above 900 px, the workspace uses a one-third/two-thirds grid with a sticky rubric panel and independently scrollable definition and transcript regions. The regions can be reached with Tab and scrolled with the keyboard. Narrower screens stack the panels and retain bounded scrolling, visible focus and player seeking controls.

`GradingWorkspace` owns the single selected-criterion state. Criteria keep their descriptions and score-level definitions visible, including when another criterion is selected. The existing player receives a stable loader and is keyed only by submission identity; selection does not change its lifetime.

Future controls can be passed as `GradingWorkspace` children and call `useGradingWorkspace()` from `frontend/src/hooks/useGradingWorkspace.ts`. The context exposes:

- `submissionId`, validated workspace `data`, `selectedCriterionId` and `selectedCriterion`.
- `selectCriterion(id)` for shared criterion selection.
- `getCurrentTime()` and `seekTo(seconds)` backed by the existing player ref.

These are connection points for transcript synchronization (11.6), evidence navigation (11.7), scoring and interval controls. This change adds no automatic transcript tracking, evidence jumps, score inputs, persistence or AI generation. Existing report and player features remain available.

## Design reference

The [team's Figma Grading Workspace, node 10:275](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-275) was inspected with its screenshot and design context. This implementation follows the rubric-left/media-right hierarchy, pale-blue selected criterion, white cards, blue controls and timestamped transcript. It retains the application's existing shell, top-right account menu and submission context. The illustration's AI scores, scoring buttons and interval controls belong to other tasks. The reference does not specify responsive, permission-error or transcription-processing layouts; those follow existing app conventions.

## Demo

1. At **1366 px**, sign in → **Submissions** → choose an exam → **Review work**. Point out the rubric, video and transcript together.
2. Play the video, select **1.5×**, and seek to a recognizable time. Select a different rubric criterion: the selected card changes while playback and speed continue.
3. Scroll inside **Transcript segments**. The rubric stays in place. Scroll inside **Rubric definitions** to inspect later definitions; the video and transcript stay in place.
4. Use **Refresh transcript**, then **Refresh viewing link**. The former reloads the saved transcript; the latter replaces the signed media link while retaining playback state.
5. Use **Back to student submissions**, choose another student, and verify that the student, rubric and transcript belong to the new submission. A processing submission shows its status rather than fabricated text.

Browser evidence and the exact verification limits are in [the screenshot notes](../previews/grading-workspace/README.md).

## Changed files

| Files | Purpose |
| --- | --- |
| `frontend/src/components/GradingWorkspace.tsx`, `GradingWorkspace.css` | Compose the split view, load and cancel workspace reads, own criterion selection, retain player identity and handle access/error states. |
| `frontend/src/components/GradingRubricPanel.tsx`, `GradingTranscriptPanel.tsx` | Accessible definition cards, controlled selection, mapped speaker/timestamp display and independent scroll regions. |
| `frontend/src/hooks/useGradingWorkspace.ts` | Shared selection, validated data and player time/seek interface for subsequent tasks. |
| `frontend/src/components/SubmissionWorkDetails.tsx` | Add panel composition and a player-ref connection, check exam identity, retain video/report reads and clear the workspace when access changes. |
| `frontend/src/lib/submissionWorkspaceApi.ts`, `examBuilderApi.ts` | Add the real authenticated workspace adapter and response checks; reuse the saved-rubric validator. |
| `frontend/src/pages/InstructorHome.tsx`, `InstructorSubmissionsPage.tsx`, `SubmissionDetailsPage.tsx`, `SubmissionDetailsPage.css` | Bind actor-owned services to existing instructor/TA routes and retain navigation; keep the ID picker on the selection screen. |
| `backend/src/controllers/submission_workspace.py`, `services/submission_workspace.py`, `repositories/submission_workspace.py`, `schemas/submission_workspace.py`, `app.py` | Register and implement the authorized read-only rubric/transcript endpoint using existing SQL helpers and tables, complete bounded paging and metadata consistency checks. |
| `frontend/src/components/GradingWorkspace.test.tsx`, `GradingRubricPanel.test.tsx`, `GradingTranscriptPanel.test.tsx`, `frontend/src/lib/submissionWorkspaceApi.test.ts` | Focused composition, accessible states, contract/cancellation and data-isolation tests. |
| `backend/tests/test_submission_workspace.py`, `test_route_guards.py` | Exercise real route/service/repository composition with intercepted PostgREST and include the new endpoint in the required authorization matrix. |
| Root, frontend and backend `README.md`; `docs/api/submission-workspace-contract.md`, `submissions-contract.md`; `docs/frontend/grading-workspace.md`, `submission-video.md`; `docs/previews/grading-workspace/` | Current integration instructions, response contract, demo, verification and synthetic browser evidence. |
| `memory-bank/README.md`, `active-context.md`, `progress.md`, `decisions-and-open-questions.md` | Dated AI-only continuity, separate from human-facing guides and live cloud state. |
