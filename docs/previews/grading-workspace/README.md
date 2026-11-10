# Grading workspace browser evidence — task 11.5

Captured on 2026-11-09 from a local **production build** of the actual authenticated application. Supabase sign-in and API responses were intercepted with synthetic instructor/TA/student fixtures. Video.js played real synthetic MP4 bytes with byte-range responses. These checks verify application integration and browser behavior; they do not verify hosted accounts, database contents, R2 signatures/CORS or a deployed transcription pipeline.

- [Desktop, 1366 × 768](desktop.png): rubric, video and transcript visible together without overlapping panels.
- [Desktop, 1366 × 900](desktop-wide.png): the split view expands with the taller viewport.
- [Narrow screen, 375 px](narrow.png): stacked regions and reachable controls.
- [Independent scrolling](scrolled.png): later rubric definitions and transcript content while the same video remains mounted.
- [Sanitized verification details](verification.json).

All **23 browser check groups pass**, with zero page errors or unexpected requests. The run covers 1366 × 900 and 1366 × 768 desktop layouts and 768/375/320 px responsive widths. On both desktop sizes the final rubric level and transcript text remain fully visible after scrolling only their regions; window scroll stays at zero and the video position does not move. It checks criterion selection while paused and playing, video-element identity, retained time/speed, independent scrolling, manual signed-link refresh and an actual five-second simulated expiry. It also covers main’s independent `GET /Transcript`, desired-state `POST /SwapSpeakers`, saved mapping after reload, timestamp seeking, exactly one transcript panel, transcript refresh without a media request, submission switching, normal instructor list navigation and back context, assigned-TA access, denied/missing/unavailable reads, transcription states and empty data, keyboard focus, media controls and cleanup on revocation/sign-out. All backend/media fixtures are synthetic and requests do not write hosted application data.

The desktop panel height follows the available viewport space, including changes when submission metadata arrives. The two scroll regions have separate scroll positions; keyboard users can focus each region and scroll it. On shorter desktop screens, the longer player help remains available to assistive technology while native playback controls stay visible.

Local validation passed **2,068 frontend tests in 84 files**, **1,150 backend tests**, oxlint, TypeScript/production and combined six-preview builds, and all 12 preview inclusion/exclusion guards. The narrowed rubric/context endpoint has 38 focused cases; main’s existing transcript and speaker-swap cases remain in the regression suite. Workspace reads do not duplicate transcript reads. Existing Vite chunk-size and Starlette TestClient deprecation warnings remain non-failing.

Commands used from the corresponding component directories:

```bash
# frontend (Node 22.22.3)
npm test -- --run
npm run lint
npm run build

# backend (existing Python 3.13 virtual environment)
.venv/bin/python -m pytest -q
```

Browser checks used local Playwright/Chromium and a temporary fixture harness; Playwright was not added as a project dependency. For a manual walkthrough after backend deployment, use the [workspace demo sequence](../../frontend/grading-workspace.md#demo). The new `/SubmissionWorkspace` route must be deployed with the frontend and checked against actual instructor/TA permissions and populated transcripts before claiming hosted completion.
