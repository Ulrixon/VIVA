# Clearer student submission controls

The former native file controls looked like plain text after the application's CSS reset. The updated panel uses prominent **Choose video file** and **Choose PDF report** buttons, keeps selected filenames visible, and explains the four steps from selection to confirmation. A **Next step** callout explains why final submission is disabled. Optional recovery instructions expand with a click or keyboard input.

Screenshots were captured on 2026-11-09 from the actual signed-in student practice page in a local production build. Each before/after pair uses the same viewport and rendered panel width. Authentication, exam/API responses, files and media devices are synthetic. The existing demo upload workflow remains unchanged; these are UI/browser checks, not proof of hosted submission.

| Before | After |
| --- | --- |
| ![Original desktop file controls](before-desktop.png) | ![Visible file controls and numbered guidance](after-desktop.png) |

More comparisons and states:

- 375 px phone: [before](before-mobile.png) → [after](after-mobile.png).
- 320 px phone: [before](before-narrow.png) → [after](after-narrow.png).
- Video selected without required PDF: [before](before-video-only.png) → [specific next action](after-video-only.png).
- [Selected filenames](selected-desktop.png), [verified uploads](verified.png), [reviewed and ready to submit](ready.png), [confirmed demo receipt](submitted.png).
- [Missing per-question recordings](question-videos-missing.png).
- [Sanitized browser results](verification.json).

All **11 browser check groups** passed in that run, plus three final capture checks, with zero page errors or unexpected requests. They cover:

- Native video/PDF file dialogs opened by pointer and Enter; correct accepted types and cancellation.
- Invalid PDF headers preserve the previous valid report/video selection; replacement/removal updates guidance.
- Whole-exam file and native-recording flows: choose video and required PDF → **Upload files** → **Uploaded and verified** → tick review → **Submit answers** → receipt restored after reload.
- Per-question completeness (0, 1 and all 3 recorded answers), required PDF and final demo submission.
- Camera/microphone capture locks the chooser buttons; stopping releases the controls.
- Long filenames, visible focus and layouts at 1280/375/320 px without horizontal page overflow.
- Recovery disclosure opens and closes with pointer and keyboard input.

Local validation: **2,024 frontend tests in 79 files**, including 25 upload-view cases (13 new); clean lint/TypeScript; production and all-six-preview builds; all 12 production exclusion/review inclusion guards. The existing bundle-size warning remains non-failing. No backend, schema, storage or upload-controller change is part of this fix.

Open the [student demo](https://viva-dev.pages.dev/demo/student) and select **Practice recording** for the browser-local workflow shown here. In **My Exams**, eligible students can instead choose **Open exam**, attach the video and PDF, upload and review the files, and select **Submit answers** to receive a cloud submission number. [Assigned-exam walkthrough](../../frontend/student-cloud-submission.md)
