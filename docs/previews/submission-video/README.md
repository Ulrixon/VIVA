# Task 11.4 — instructor review and playback previews

These screenshots come from the synthetic task 11.4 preview. To reproduce it, build and serve the [submission-video preview](../../../frontend/README.md#component-previews), then open `/previews/submission-video/#overview` or `/previews/submission-video/` for player recovery. To review saved cloud submissions, open the [instructor demo](https://viva-dev.pages.dev/demo/instructor) and choose **Submissions**.

The preview mocks the instructor backend. Exams, roster members, statuses and work samples are synthetic, read-only data, independent of the student recorder’s local demo receipts. Video playback and PDF opening/downloading work in the browser. No real student records, grades or storage objects are loaded or changed.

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

In the fixture overview, choose **Algorithms oral exam** to see eight students, six submissions and two missing responses. Filter by **Not submitted**, return to all students, choose **Review work**, and play the recording or open the PDF. The player recovery demo covers a five-second viewing grant, retry, access denial and playback failure.

The original local run passed 37 compiled browser groups using synthetic accounts and intercepted APIs. Its PDF check verified that the downloaded file parsed as a one-page document. See the [user guide](../../user-guide.md#4-follow-submissions) for the current instructor workflow.
