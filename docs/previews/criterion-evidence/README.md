# Task 11.7 — Criterion evidence browser verification

Captured November 13, 2026 from the local **compiled opt-in review artifact**, using native Chromium, React and Video.js. Rubric, transcript, citations and viewing links are clearly labeled development fixtures. There is no real account, backend request or grading write. Current instructor and TA workspaces load supported citations from the authenticated `/SubmissionWorkspace` response. To try a saved submission, use the [TA demo](https://viva-dev.pages.dev/demo/ta) and select a criterion with a supported citation.

All **20 browser groups passed in that run**, with zero page errors or unexpected external requests. The [sanitized verification report](verification.json) records the assertions, geometry and limits.

| Capture | Verified behavior |
| --- | --- |
| [Multiple citations](multiple-evidence.png) | Criterion 1 has two unique citations at 4s and 12s. Activation seeks to 4s and makes the first cited words readable. |
| [No citations](no-evidence.png) | Criterion 2 clears evidence and shows the explicit no-evidence message while the video remains at 4s. |
| [Current and cited](current-and-evidence.png) | The 12s row has separate Current and Cited evidence badges; 1.5× playback speed remains selected. |
| [Compact desktop](desktop-compact.png) | At 1366 × 768, criterion activation leaves the first cited words fully readable and the panels do not overlap. |
| [Narrow layout](narrow.png) | At 375 px, controls and independently scrolling panels remain usable without horizontal page overflow. |

The run also checks single citations, out-of-order/duplicate IDs, ignored rejected references, unsupported criteria, pointer/Enter/Space activation, visible keyboard focus, preservation of playing and paused state, the same player across criterion and mapping updates, independent Current/evidence highlighting, transcript gaps, explicit transcript-only scrolling, manual-follow/resume behavior, annotation/control clicks, mapping refresh without navigation, submission identity changes and repeated navigation.

Three additional cases delay **only a local MP4 fixture** before metadata: a valid activation queues the 4s seek; switching to a no-citation criterion cancels that pending seek; and a mapping refresh cancels an obsolete queued target without jumping to the replacement citation. The source-refresh check waits for a new ready media source before comparing playback state; native scroll anchoring may differ by up to two pixels.

## Local demo

From `frontend/`, build the submission-video review entry with `VIVA_SUBMISSION_VIDEO_PREVIEW=true npm run build`, serve it with the project's preview command, and open `/previews/submission-video/#evidence`. This entry is excluded from ordinary production builds. The validation run used Node 22 and temporary Playwright tooling with an existing Chromium installation; no application dependency was added.

1. Select **criterion 1**. Both IDs `905` and `913` are cited; the video seeks to 0:04. Scroll the transcript to 0:12 to see the second citation.
2. Select **criterion 2**. The note says “No cited evidence for this criterion.” The video's time and playback state stay unchanged.
3. Activate criterion 3 using Enter or Space: only its accepted 0:09 reference is used.
4. Return to criterion 1, then use **Change citation fixture and refresh**. The highlight moves to the replacement 0:14 citation without moving the video; activating criterion 1 again performs that seek.
5. Use **Next submission**. Previous evidence is cleared until a criterion is activated for the new submission.

Viewing-link refresh in this demo uses new local Blob URLs through the existing loader. These checks establish frontend/controller behavior, not real signed-cloud-link acceptance, hosted authorization, AI citation quality or a working production citation API.
