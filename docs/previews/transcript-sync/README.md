# Task 11.6 browser evidence

Captured November 11, 2026 from the local **compiled production application**. Authenticated API responses, account identities and transcripts were intercepted with synthetic fixtures; Video.js played actual synthetic MP4 bytes with range support. No hosted accounts, recordings or database rows were changed. These screenshots establish frontend behavior, not live Supabase/R2/transcription acceptance.

| Screenshot | What it demonstrates |
| --- | --- |
| [Desktop, 1366 × 768](desktop.png) | Actual instructor submission route; rubric, native Video.js player and complete highlighted transcript row fit together. |
| [Desktop, 1366 × 900](desktop-wide.png) | The existing split layout with synchronized transcript rows. |
| [Following paused, 1366 × 768](following-paused-compact.png) | Actual shared grader route; Resume following and a complete current row fit without overlapping controls. |
| [Phone, 375 px](narrow.png) | Existing responsive navigation and stacked rubric/video/transcript, with usable seek controls and highlighting. |
| [Current and cited states](active-and-cited.png) | A separate, compiled **test-only** harness renders the real workspace/context to exercise Task 11.7 extension points. Its probe buttons are not part of the production application. |

All **23 strict browser groups passed in that run**: 20 groups against the actual authenticated application and three against the separate real-component/context harness. There were zero page errors and zero unexpected requests. The [sanitized verification summary](verification.json) records the viewport sizes and checks.

The checks cover three different row seeks, Enter/Space activation, native playback and manual seeking, half-open boundaries, gaps and overlaps, end clearing, follow suspension/resumption, independent scrolling, mapped roles and speaker correction, transcript reload, criterion continuity, signed-link replacement and a simulated five-second expiry, denied access, repeated navigation/listener cleanup, and submission/API ownership. The context harness checks simultaneous current/cited states, unknown IDs and retained old callbacks that must not affect another submission.

Final local verification also passed **2,172 frontend tests in 85 files**, lint, TypeScript, production and combined-six-preview builds, and all 12 production/review artifact guards. The existing bundle-size warning remains non-failing. Backend/API/database contracts were not modified by Task 11.6.

To try a saved transcript on the shared site, open the [TA demo](https://viva-dev.pages.dev/demo/ta), select **Grade submission** on an assigned row, and click a timestamp in **Transcript**. See the [three-segment walkthrough](../../frontend/transcript-synchronization.md#demo) for more playback controls. The original checks used local Playwright/Chromium and synthetic fixtures.
