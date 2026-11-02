# Task 11.4 — instructor review and playback previews

Open the [class submissions overview](https://pr-44.viva-dev.pages.dev/previews/submission-video/#overview) without login, or sign in as an instructor at the [PR application](https://pr-44.viva-dev.pages.dev/instructor/submissions) and choose **Submissions**. The [player recovery demo](https://pr-44.viva-dev.pages.dev/previews/submission-video/) is a second tab in the independent preview. Use the latest successful PR deployment.

The instructor backend is intentionally mocked. Exams, roster members, statuses and work samples are synthetic, read-only data, independent of the student recorder’s local demo receipts. Video playback and PDF opening/downloading work in the browser. No real student records, grades or storage objects are loaded or changed.

| View | Screenshot |
| --- | --- |
| Complete exam roster, submission counts and review actions | ![Instructor overview](overview-desktop.png) |
| Not-submitted filter and missing-work rows | ![Missing submissions](not-submitted.png) |
| Selected student’s video and PDF report | ![Individual submitted work](work-details.png) |
| Mobile roster with visible Review buttons | ![Mobile overview](overview-mobile.png) |
| Mobile video and written report | ![Mobile submitted work](work-mobile.png) |
| Player link-renewal controls and time/seek interface | ![Player recovery demo](desktop.png) |
| Permission denial stops playback and requests | ![Access denied](access-denied.png) |

Additional captures: [320px roster](overview-narrow.png), [320px detail](work-narrow.png), [375px player](mobile.png), [320px player](narrow.png), and [shared authenticated reader with intercepted API](instructor-page.png).

For a presentation: choose Algorithms oral exam → show8students/6submitted/2missing → filter Not submitted → return All students → Review work → play at1.5× and seek → open/download the PDF → refresh its link while the video stays in place → Back → choose Practice oral exam (all8missing). Then use Player link recovery demo for a five-second grant, network retry, denied access and native media failure. The [integration guide](../../frontend/submission-video.md) explains controls and real backend dependencies.

Final expanded local verification:1,823frontendtests, lint/TypeScript/buildguards and37compiledbrowsergroups with synthetic Auth/intercepted APIs. Native PDF navigation and download are checked; the downloaded PDF independently parses as a valid one-page file. A headless browser does not establish PDF viewer painting. The preview does not establish real instructor/TA authorization, R2 signing or student-to-instructor persistence.
