# Recording and submission screenshots — tasks 9.5/9.6

These October 28, 2026 screenshots show the actual signed-in student page using synthetic Auth/API fixtures, synthetic native camera/audio, and test-only speech results. The screenshot harness is not shipped. No real person, student answer, password, key or signed URL appears here.

Open [PR #39's student preview](https://pr-39.viva-dev.pages.dev/student/recording-demo), sign in as a student, and follow the [complete demo guide](../../frontend/exam-recording.md).

| Per-question videos and confirmed demo submission | One selected whole-exam video and PDF |
| --- | --- |
| ![Three separate question videos plus a verified report and demo submission receipt](per-question-submitted.png) | ![One selected video file plus PDF, verified before final demo submission](whole-video-submitted.png) |

| Live transcript and typed fallback | Failed report with successful videos retained |
| --- | --- |
| ![Opted-in live transcript with final words and independent typed notes](live-transcript.png) | ![Report interrupted while offline; all three verified question videos retained and Retry available](upload-retry.png) |

| Mobile — 375px | Narrow — 320px |
| --- | --- |
| ![Student recording and submission at 375px with persistent compact sidebar](mobile.png) | ![Student recording and submission at 320px without horizontal overflow](narrow.png) |

The browser recording and IndexedDB persistence are genuine. Upload progress here is explicitly simulated from local File bytes; **Submitted (demo)** is a locally persisted receipt, not a hosted R2/Postgres submission. Real cloud submission still requires the backend finalizer and agreed per-question API/schema. Browser speech support, recognition accuracy and physical camera/microphone testing remain separate from these deterministic captures.
