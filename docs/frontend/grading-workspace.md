# Grading workspace — task 11.5

The submission details screen keeps saved rubric definitions on the left, with the existing Video.js player and transcript on the right. The student, exam, upload time and submission status remain above the split view. The written-report controls remain below it.

## Open the workspace

1. Sign in as an instructor. Choose **Submissions** in the left sidebar (`/instructor/submissions`).
2. Choose an exam, then **Review work** on a submitted student's row. The route is `/instructor/submissions/:submissionId`. The back link preserves the exam, status filter and search.
3. An assigned course TA can open `/grader/submissions`, enter a supplied submission ID, and open the same workspace. TA is a course role; the account's global role may be `student`. The backend checks the assignment. **Choose another submission** returns to the ID picker.

Use the application's configured Supabase/API connection for normal review. There is no synthetic-data fallback on either authenticated workspace route. Existing isolated task-11.4 video recovery and class-preview pages remain separate demonstrations.

## Data and authorization

- `createSubmissionWorkspaceApi` uses the existing authenticated API client for **`GET /SubmissionWorkspace?submission_id=…`**. It loads the saved exam title, submission context and rubric criteria/levels. The existing **`GET /Transcript?submission_id=…`** supplies the transcript independently. The backend reuses `viva_submission_read` and the grader-only `viva_submission_staff_access` helper before reading rubric definitions. An owning student's video access does not grant grading access.
- The [workspace read contract](../api/submission-workspace-contract.md) uses existing database fields and the saved-exam rubric types. IDs remain decimal strings. Transcript times are milliseconds and speaker roles come from the existing [transcript read/swap contract](../api/transcription-jobs-contract.md). The frontend keeps raw speaker identifiers only to apply the server-returned mapping; it performs no diarization or speaker-role inference.
- `SubmissionWorkDetails` still shares its initial **`GET /IndividualSubmission`** response between video, submission context and report controls. The existing player renews signed links through that endpoint and retains its position, speed and paused/playing state. Refreshing the transcript does not renew or recreate the player.
- The main branch’s `SubmissionTranscriptPanel` remains the single transcript view: **Reload transcript** reads `/Transcript`, timestamp buttons seek the same player, and **Swap speakers** sends the desired `speakers_swapped` state to the existing `/SwapSpeakers` endpoint. A successful swap applies the returned server mapping; reloading reads the saved mapping. Neither action recreates the player or resets the selected criterion.
- A transcript that is not ready shows the submission’s pending, processing or failed state with **Check again**. Invalid, unavailable and denied responses show clear errors. Reloading does not start transcription. Empty rubrics remain empty. Terminal transcript, media or report access errors clear workspace data and media; loading and transient failures leave recovery/navigation available.

This implementation adds the backend read route but does **not** deploy it. The normal API must deploy this branch's backend together with the frontend. The supplemental rubric read uses existing schema section 18 authorization and rubric tables; it adds no SQL migration. Main’s existing `/Transcript` and `/SwapSpeakers` need their reviewed schema functions, including section 24 for transcript reads, to be installed on the target database. Populated transcripts still depend on the team's existing transcription pipeline and its schema/runtime configuration. Hosted API, R2 playback and real instructor/TA walkthroughs must be verified after deployment; intercepted browser fixtures do not establish hosted completion.

## Layout and extension points

At desktop widths above 900 px, the workspace uses a one-third/two-thirds grid with a sticky rubric panel and independently scrollable definition and transcript regions. The regions can be reached with Tab and scrolled with the keyboard. Narrower screens stack the panels and retain bounded scrolling, visible focus and player seeking controls.

`GradingWorkspace` owns the single selected-criterion state. Criteria keep their descriptions and score-level definitions visible, including when another criterion is selected. The existing player receives a stable loader and is keyed only by submission identity; selection does not change its lifetime.

Future controls can be passed as `GradingWorkspace` children and call `useGradingWorkspace()` from `frontend/src/hooks/useGradingWorkspace.ts`. The context exposes:

- `submissionId`, validated workspace `data`, `selectedCriterionId` and `selectedCriterion`.
- `selectCriterion(id)` for shared criterion selection.
- `getCurrentTime()` and `seekTo(seconds)` backed by the existing player ref.
- Task 11.6's `transcriptSegments`, `activeTranscriptSegmentId`, `citedTranscriptSegmentIds`, `setCitedTranscriptSegmentIds(ids)` and `seekToTranscriptSegment(id)` for independent playback/citation state and ID-based integration.

Task 11.6 adds automatic playback highlighting, whole-row keyboard seeking and controllable transcript following through the same player. See the [synchronization rules and three-segment demo](transcript-synchronization.md). These interfaces also support future evidence navigation (11.7), scoring and interval controls. Citation persistence, new score inputs, grading writes and AI generation remain separate tasks. Speaker-label saving, report actions and player controls remain available. Interval marking (11.8) uses them; see below.

## Marked intervals — task 11.8

Each grader marks their own evidence on the video:

1. Play the video to where the evidence starts and press **Mark start** (on the row above the transcript).
2. Play to where it ends and press **Mark end**. An end at or before the start is refused with a message; **Cancel** drops the start.
3. The new interval links to the criterion selected in the rubric. Open the **My intervals (n)** tab to see the list: click a time range to seek the video there, change its criterion (or "Whole submission"), add a note, or delete it.

Saving: the marks are kept in this browser's `localStorage`, one draft per grader and submission (`viva:grader-intervals:v1:<grader id>:<submission id>`), and saved on every change, so a reload shows the same start/end times. Other graders and other submissions do not see them. If the browser blocks storage, the panel says the marks will be lost on reload. The server saves them with the score through `POST /SubmitScore` (task 12.2); see the proposed `intervals` field in `docs/api/submit-score-contract.md`. Until 12.2 ships, marks do not move between browsers or devices.

Shape: `start_ms`, `end_ms`, `criterion_id` (or null) and `note`, the `grader_intervals` columns. Limits: 100 intervals per submission, notes of 500 characters, whole milliseconds within INTEGER.

The transcript and the interval list are tabs in the lower right panel, so the video and transcript keep their height; the transcript stays mounted (and keeps its state) while the interval tab is open.

Try it: in a PR preview, open `/previews/submission-video/#overview`, choose a student whose work is ready, then mark, reload and reopen the same student. The demo backend now supplies a synthetic two-criterion rubric, so the overview opens the full grading workspace.

Tests: `npm test -- graderIntervals GraderIntervalsPanel submissionReviewApi` (reducer, time conversion and display, storage keyed by grader and submission, corrupt-data handling, the /SubmitScore payload, panel rendering and the demo rubric).

Code: `frontend/src/lib/graderIntervals.ts`, `frontend/src/components/GraderIntervalsPanel.tsx` (+ `.css`), wired in `GradingWorkspace.tsx` through the new `actorId` prop.

## Design reference

The [team's Figma Grading Workspace, node 10:275](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-275) was inspected with its screenshot and design context. This implementation follows the rubric-left/media-right hierarchy, pale-blue selected criterion, white cards, blue controls and timestamped transcript. It retains the application's existing shell, top-right account menu and submission context. The illustration's AI scores, scoring buttons and interval controls belong to other tasks. The reference does not specify responsive, permission-error or transcription-processing layouts; those follow existing app conventions.

## Demo

1. At **1366 px**, sign in → **Submissions** → choose an exam → **Review work**. Point out the rubric, video and transcript together.
2. Play the video, select **1.5×**, and seek to a recognizable time. Select a different rubric criterion: the selected card changes while playback and speed continue.
3. Scroll inside **Transcript segments**. The rubric stays in place. Scroll inside **Rubric definitions** to inspect later definitions; the video and transcript stay in place.
4. Use **Swap speakers**, confirm that the displayed Examiner/Student labels change, then **Reload transcript** to verify the saved mapping. Swap again to restore it. Use a timestamp to seek, then **Refresh viewing link**: media renewal retains position, speed and paused/playing state. Transcript reads and swaps do not renew the media link.
5. Use **Back to student submissions**, choose another student, and verify that the student, rubric and transcript belong to the new submission. A processing submission shows its status rather than fabricated text.

Browser evidence and the exact verification limits are in [the screenshot notes](../previews/grading-workspace/README.md).

## Changed files

| Files | Purpose |
| --- | --- |
| `frontend/src/components/GradingWorkspace.tsx`, `GradingWorkspace.css` | Compose the split view, load and cancel workspace reads, own criterion selection, retain player identity and handle access/error states. |
| `frontend/src/components/GradingRubricPanel.tsx`, `SubmissionTranscriptPanel.tsx` | Accessible definitions and controlled selection, plus main’s single mapped transcript, timestamp seeking, speaker swap and independent scrolling. |
| `frontend/src/hooks/useGradingWorkspace.ts` | Shared selection, validated data and player time/seek interface for subsequent tasks. |
| `frontend/src/components/SubmissionWorkDetails.tsx` | Add panel composition and a player-ref connection, check exam identity, retain video/report reads and clear the workspace when access changes. |
| `frontend/src/lib/submissionWorkspaceApi.ts`, `examBuilderApi.ts` | Add the real authenticated workspace adapter and response checks; reuse the saved-rubric validator. |
| `frontend/src/pages/InstructorHome.tsx`, `InstructorSubmissionsPage.tsx`, `SubmissionDetailsPage.tsx`, `SubmissionDetailsPage.css` | Bind actor-owned services to existing instructor/TA routes and retain navigation; keep the ID picker on the selection screen. |
| `backend/src/controllers/submission_workspace.py`, `services/submission_workspace.py`, `repositories/submission_workspace.py`, `schemas/submission_workspace.py`, `app.py` | Register and implement the authorized read-only rubric/context endpoint using existing SQL helpers and tables. Existing `/Transcript` owns transcript reads, so the workspace adds no duplicate transcript query or snapshot. |
| `frontend/src/components/GradingWorkspace.test.tsx`, `GradingRubricPanel.test.tsx`, `SubmissionTranscriptPanel.test.tsx`, `frontend/src/lib/submissionWorkspaceApi.test.ts` | Focused composition, accessible states, contract/cancellation and data-isolation tests. |
| `backend/tests/test_submission_workspace.py`, `test_route_guards.py` | Exercise real route/service/repository composition with intercepted PostgREST and include the new endpoint in the required authorization matrix. |
| Root, frontend and backend `README.md`; `docs/api/submission-workspace-contract.md`, `submissions-contract.md`; `docs/frontend/grading-workspace.md`, `submission-video.md`; `docs/previews/grading-workspace/` | Current integration instructions, response contract, demo, verification and synthetic browser evidence. |
| `memory-bank/README.md`, `active-context.md`, `progress.md`, `decisions-and-open-questions.md` | Dated AI-only continuity, separate from human-facing guides and live cloud state. |
