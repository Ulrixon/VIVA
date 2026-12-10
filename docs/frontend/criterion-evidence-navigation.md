# Criterion evidence navigation — Task 11.7

The grading workspace reuses its selected criterion, transcript and Video.js player. Activating a criterion title highlights all accepted citations and jumps to the earliest cited start time. The transcript scrolls within its own panel and pauses automatic following so the evidence can be read. **Resume following** restores playback following.

## Try it on the development website

1. Open the [TA demo](https://viva-dev.pages.dev/demo/ta) and choose **Grading**, or open the [instructor demo](https://viva-dev.pages.dev/demo/instructor) and choose **Submissions**.
2. Select an assigned exam and open a submitted response. Choose a response with a ready transcript and a supported AI suggestion that cites at least one segment. An eligible grader can request preliminary grading under **Evidence and AI tools** if suggestions are missing.
3. Activate the rubric criterion title. The cited lines are highlighted and the video seeks to the earliest one. For example, if a criterion cites lines beginning at 0:04 and 0:12, the video seeks to 0:04 and both lines are marked **Cited evidence**.

The authenticated workspace reads checked citations from `GET /SubmissionWorkspace`. A suggestion marked **Unsupported** or **Generation failed** has no cited jump. Graders can also record their own time intervals under **Mark start** and **Mark end**. [Workspace guide](grading-workspace.md)

## Behavior

- Activate a criterion using its title button, Enter or Space. Clicking other controls does not trigger evidence navigation.
- Accepted references resolve only against the current submission's validated transcript. Duplicate IDs are deduplicated; rejected, pending, malformed, missing and ambiguous references cannot authorize a jump.
- The first target is the earliest start time, using the existing transcript ordering to break ties. Backend milliseconds are converted once by the shared timeline boundary.
- A criterion with no usable citations clears the previous evidence highlights and displays **No cited evidence for this criterion**. Video time, speed and paused/playing state stay unchanged.
- Amber **Cited evidence** and blue **Current** playback states remain independent; one segment can have both.
- Refreshing evidence changes highlights without seeking. The initial selection, a new submission and an unavailable source never cause an automatic jump. A queued evidence jump is discarded if its criterion/target is no longer valid before metadata becomes ready.
- The native player and its existing signed-link refresh are reused. Criterion selection never remounts the player. Manual transcript seeking supersedes a pending evidence jump.

Finishing a preliminary grading job or pressing **Refresh cited evidence** reloads the evidence through `refreshCriterionEvidence()`. The context also exposes `setCitedTranscriptSegmentIds()` to narrow the accepted set for the selected criterion.

## Development demo

The existing review build includes an explicitly labeled local fixture provider. It makes no grading, AI-generation or cloud requests. Video playback uses a local synthetic MP4.

```bash
cd frontend
VIVA_SUBMISSION_VIDEO_PREVIEW=true npm run build
npm run preview -- --host 127.0.0.1 --port 4287
```

Open `http://127.0.0.1:4287/previews/submission-video/#evidence`.

1. Select **criterion 1**. Segments `905` and `913` become cited, and video seeks to **0:04** even though the fixture lists the later citation first and repeats an ID.
2. Select **criterion 2**. The no-evidence note appears, highlights clear, and video time remains unchanged.
3. Select **criterion 3**. Its accepted segment at **0:09** is highlighted; its rejected reference is omitted.
4. Select **criterion 4** to check the unsupported case. No citation navigation is allowed.
5. Use **Change citation fixture and refresh**. Highlights update without moving the video. Activate the criterion again to jump to its new first citation at **0:14**.
6. Use **Next submission**. Previous citation highlights are removed until a criterion is activated for the new submission.

The review entry and fixtures are excluded from ordinary production artifacts. See the [typed boundary and backend dependencies](../api/criterion-evidence-boundary.md) and [browser evidence](../previews/criterion-evidence/README.md) for verification limits.

## Original review

Transcript synchronization merged on November 16, 2026 in [PR #65](https://github.com/Ulrixon/VIVA/pull/65). The first evidence-navigation implementation merged on November 20 in [PR #67](https://github.com/Ulrixon/VIVA/pull/67). Its screenshots used synthetic citations. The development walkthrough above uses the signed-in grader's assigned submissions.

## Implementation map

| Files | Purpose |
| --- | --- |
| `frontend/src/components/GradingWorkspace.tsx`, `.css`; `GradingRubricPanel.tsx`; `frontend/src/hooks/useGradingWorkspace.ts` | Reuse criterion selection, load the injected source after authorization, replace evidence highlights, expose refresh, and show citation state. |
| `frontend/src/lib/criterionEvidence.ts`, `.test.ts` | Typed normalized boundary; runtime validation, deduplication and chronological resolution. |
| `frontend/src/components/SubmissionTranscriptPanel.tsx`, `.test.tsx`; `frontend/src/lib/transcriptEvidenceScroll.ts` | Explicit activation scrolls the transcript only, independently of Current highlighting and automatic following. |
| `frontend/src/components/SubmissionVideoPlayer.tsx`, `SubmissionWorkDetails.tsx`; `frontend/src/lib/submissionPlayback.ts`, `.test.ts` | Forward revocable evidence seeks through the existing player and details wrapper; preserve readiness, refresh restoration and manual seek priority. |
| `frontend/src/preview/CriterionEvidencePreview.tsx`, `.css`, `.test.tsx`; `criterionEvidenceFixtures.ts`; `submission-video-main.tsx` | Explicitly labeled development-only demo with multiple/no/invalid evidence, source refresh and submission switching. |
| `frontend/scripts/check-submission-video-preview-build.mjs` | Assert the demo is included only in review artifacts. |
| Root/frontend READMEs, API guide, browser evidence and `memory-bank/` | Human handoff, measured verification and separate AI-only continuity. |
