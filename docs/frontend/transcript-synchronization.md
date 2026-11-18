# Transcript synchronization — Task 11.6

The instructor and assigned-TA grading workspace displays the real saved transcript beside the existing Video.js player. Open **Submissions → choose an exam → Review work**, or an assigned TA's `/grader/submissions/:id` route. Task 11.6 extends the existing panel and player; it adds no backend endpoint, transcription provider, grading write, or production sample-data fallback.

## Data and time

`GET /Transcript?submission_id=…` is read through the existing authenticated API client. Its stable `segment_id` identifies each row. `speaker` is the backend's mapped `student`, `examiner`, or `unknown` role, including saved speaker corrections. The frontend never infers roles from row order or raw pyannote labels.

The API DTO retains explicit `startMs`/`endMs` millisecond fields. `normalizeTranscriptTimeline` converts them into explicitly named `startSeconds`/`endSeconds` once at the transcript/player boundary. Player time and seeks use seconds. Timestamps display `m:ss`, changing to `h:mm:ss` at one hour.

Rows are ordered by start, segment number, then stable segment ID. Active intervals are **start ≤ current time < end**. During overlap, the segment with the latest start wins; equal starts prefer the lower segment number, then lexical segment ID. Gaps, unavailable media, and playback ending clear the playing state. Invalid intervals and ambiguous duplicate IDs do not create seek targets. The authenticated API validator continues to reject malformed responses rather than treating unverified data as a real transcript.

## Interaction

- Click a transcript row, or focus it and press Enter/Space, to seek the same player. Seeking preserves playback speed and the existing paused/playing state.
- The blue **Current** row follows actual player time and native seeks. It is independent of the amber **Cited evidence** state reserved for Task 11.7 callers.
- Following scrolls only the transcript region when the active segment changes. Wheel, touch, or scroll-navigation keys inside that region pause following. Use the follow control to resume; it does not start playback or move keyboard focus.
- Existing **Swap speakers**, **Reload transcript**, rubric selection, navigation and report actions remain available. Transcript reads and speaker changes do not reload the video.
- The player queues seeks before metadata is ready. Signed-link refresh retains the previous valid time until the replacement source is restored, avoiding a temporary highlight at zero.
- Submission or authenticated API changes retire the previous data/time scope. Player subscriptions and listeners are removed when their owner unmounts.

The panel preserves the actual API's `409 transcript_not_ready` behavior: `uploaded` shows waiting, `transcribing` shows processing, and `error` shows failed transcription. **Check again** reloads; it does not start a transcription job. Access errors clear the workspace's private content through the existing authorization flow.

## Reusable interfaces

`SubmissionVideoPlayer.onPlaybackTimeChange(seconds | null)` receives actual current-source playback time. Its callback can change without recreating the player. The controller's `subscribeToTime` returns an unsubscribe function.

`SubmissionTranscriptPanel` accepts `currentTime`, `citedSegmentIds`, `onActiveSegmentChange`, and `onTranscriptChange`, in addition to the existing authenticated API and readiness-aware `onSeek` callback.

`useGradingWorkspace()` exposes:

- `transcriptSegments`: validated chronological segments with stable IDs, mapped roles and explicit millisecond fields.
- `activeTranscriptSegmentId`: the currently playing segment, or `null`.
- `citedTranscriptSegmentIds` and `setCitedTranscriptSegmentIds(ids)`: independent, submission-scoped evidence emphasis; unknown IDs are ignored.
- `seekToTranscriptSegment(id)`: seeks through the existing player and returns `false` for an unknown ID.
- Existing criterion selection, `getCurrentTime()` and `seekTo(seconds)`.

These are integration points, not a new citation-saving or scoring workflow. Task 11.7 can supply evidence IDs without changing playback highlighting.

## Demo

1. Open a submission containing a saved transcript. Keep rubric, video and transcript visible together at 1366 px.
2. Pause the video and select **1.5×**. Click three rows with different timestamps; each seek lands at the corresponding start while the video stays paused and at 1.5×. Activate a row using Enter or Space as well.
3. Press Play. Watch the blue Current row move across segment boundaries. Seek manually with the Video.js progress control and verify that the highlight follows. A gap has no Current row.
4. Scroll the transcript away from playback. Confirm following pauses and the text stays where you placed it; resume following with its control. The rubric remains independently scrollable.
5. Refresh the viewing link and confirm time, speed and synchronization survive. Play to the end and verify the playing highlight clears.
6. Return to the list and open another submission. Confirm its speaker labels, transcript and highlighting replace the previous submission's state.

## Design and verification limits

The existing [Figma grading-workspace reference, node 10:275](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-275) was inspected with design context and screenshot. The existing split layout, white cards, blue controls and pale-blue active treatment are reused. Follow-paused, simultaneous playing/cited, processing/error and narrow-width states are not specified in that illustration and use application conventions.

Normal routes require the existing `/SubmissionWorkspace`, `/IndividualSubmission`, `/Transcript` and `/SwapSpeakers` APIs and their database prerequisites. Fixtures and synthetic media used in automated browser checks do not establish live Supabase/R2/transcription acceptance. This task does not deploy services or alter hosted records.

Final verification passed **2,172 frontend tests**, lint/TypeScript, production and combined-six-preview builds, all 12 artifact guards and **23 strict browser groups**. See the [screenshots and exact browser-test limits](../previews/transcript-sync/README.md).
