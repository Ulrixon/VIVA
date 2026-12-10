# Recording and submission screenshots — tasks 9.5/9.6

These October 28, 2026 screenshots show the actual signed-in student page using synthetic Auth/API fixtures, synthetic native camera/audio, and test-only speech results. The screenshot harness is not shipped. No real person, student answer, password, key or signed URL appears here.

To try the current interface, open the [student demo](https://viva-dev.pages.dev/demo/student), then choose **Practice recording**. Assigned exams are available under **My Exams**. [Student guide](../../user-guide.md#students)

| Per-question videos and confirmed demo submission | One selected whole-exam video and PDF |
| --- | --- |
| ![Three separate question videos plus a verified report and demo submission receipt](per-question-submitted.png) | ![One selected video file plus PDF, verified before final demo submission](whole-video-submitted.png) |

| Live transcript and typed fallback | Failed report with successful videos retained |
| --- | --- |
| ![Opted-in live transcript with final words and independent typed notes](live-transcript.png) | ![Report interrupted while offline; all three verified question videos retained and Retry available](upload-retry.png) |

| Mobile — 375px | Narrow — 320px |
| --- | --- |
| ![Student recording and submission at 375px with persistent compact sidebar](mobile.png) | ![Student recording and submission at 320px without horizontal overflow](narrow.png) |

The browser recording and IndexedDB persistence are genuine. Upload progress here is explicitly simulated from local File bytes; **Submitted (demo)** is a locally persisted receipt, not a hosted R2/Postgres submission. For assigned exams, the current application verifies files in R2 and finalizes the submission through `/SubmitExam`. See the [cloud submission guide](../../frontend/student-cloud-submission.md). Browser speech support, recognition accuracy and physical camera/microphone testing remain separate from these deterministic captures.
