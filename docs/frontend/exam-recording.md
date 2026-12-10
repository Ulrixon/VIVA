# Student recording and submission — tasks 9.5 and 9.6

Students can record or choose one whole-exam video or a clip for each question, then review and submit the videos with a PDF. [Current student submission walkthrough](student-cloud-submission.md)

## Submit an assigned exam

The submission panel now has prominent **Choose video file** and **Choose PDF report** buttons, visible selected filenames, four numbered steps, and a **Next step** message beside final submission. The message explains which requirement is missing while **Submit answers** is disabled.

1. **Choose your video.** Record and stop an answer on this page, or choose an MP4/WebM file from your device (up to 500 MiB). In separate-question mode, supply one recording or selected file for every question. The videos together can total up to 500 MiB.
2. **Add your written report.** Choose a PDF up to 25 MiB. This interface requires the report in both recording modes. Invalid replacements keep the previous valid selection.
3. **Upload your files.** Choose **Upload files**, keep the page open, and wait until every file says **Uploaded and verified**. If a file fails, **Retry failed files** keeps successful files.
4. **Review and submit.** Tick **I reviewed the uploaded videos and report**, then choose **Submit answers** and wait for a confirmation receipt. Choosing files or saving a draft alone does not submit an answer.

At the November 9 checkpoint the application used simulated uploads and a local **Submitted (demo)** receipt. See the [before/after screenshots and browser evidence](../previews/student-submission-guidance/README.md).

On the [shared student site](https://viva-dev.pages.dev/demo/student), **My Exams → Open exam** loads an assigned exam and saves completed submissions in the cloud. **Practice recording** uses sample questions and keeps its demo receipt on the device. The original recorder and draft recovery merged on November 2, 2026. [PR #39](https://github.com/Ulrixon/VIVA/pull/39)

## Navigation and demo

1. Student login → **Practice recording** in the persistent left sidebar. On narrow screens the visible label is **Practice**, with the full accessible name. This page needs no assigned exam. For an assigned exam, use **My Exams → Open exam**. Its questions come from the authenticated `GET /StudentExamSubmission` response.
2. Choose **One video for the whole exam** or **Separate video for each question**. In per-question mode, **Answer question 1** jumps to that question’s recording controls. Use **Previous question** or **Next question** to change questions. Each question owns its latest video and transcript; switching mode preserves both sets. Only the selected mode is submitted.
3. Choose a **Camera** and **Microphone**. **Refresh devices** updates the list without requesting capture. Names may stay generic until permission is granted. Press **Record**, allow both devices, speak for about 15 seconds, and show the live camera, timer and sound-level meter. Stop before changing recording sources. Playback speaker selection appears only where supported; system output remains the fallback.
4. Optionally enable **Live transcript while recording** before Record. Final and interim words appear separately. **Start/Retry live transcript** and **Stop live transcript** let you recover or pause dictation while video capture continues. Typed responses remain available without speech support. Recognition may send audio to the browser provider and may use its default microphone rather than the microphone selected for the recorded video. Review the words for mistakes; typed notes are appended to the recognized final transcript.
5. Press **Stop**, play the native video preview with audible sound, then try **Re-record** or **Discard recording**. Re-record replaces only the current question or whole-exam take. **Download recording** saves that take locally. Only one camera/recorder session may run at a time; changing question/mode is locked during capture/finalization.
6. Choose **Upload and submit**. Use the recorded answers or choose MP4/WebM files, one for the exam or one per question. Select one PDF report, up to 25 MiB. If you choose an invalid replacement, the page keeps the previous valid file.
7. Choose **Save draft** to store videos, transcripts, report/source selection and both recording modes in this browser. Reload, then **Load saved draft**. Replacing current work requires an explicit second confirmation; Cancel retains the current work. **Delete saved draft** removes that local copy while keeping current selections. Drafts are scoped to the signed-in student and exam. On a shared device, delete them when finished.
8. Choose **Upload files**. Watch each video's and report's progress through transfer and verification. Transfer reaching 100% does not enable final submission until every selected file is verified. In per-question mode the rows identify Question 1, Question 2, etc., even if native filenames match.
9. Check **I reviewed the uploaded videos and report**, then **Submit answers**. For an assigned exam, wait for the server receipt and submission number. Reopen the work through **My Exams → Review submission**. Practice recording saves its **Submitted (demo)** receipt in this browser and offers **Clear local demo receipt**.

## Recovery checks

- Disconnect while the report uploads after the video is verified. Reconnect and choose **Retry failed files**: the verified video is reused. A failed single-file PUT restarts that file; there is no multipart byte-position resume.
- **Cancel upload** stops pending work and retains selected files and already verified successes. It cannot undo a completed server verification. Upload again to continue.
- If verification fails after transfer completes, retry verification without another PUT. If final confirmation fails, retry **Submit answers** without transferring verified files again. An expired signed URL is renewed for the affected file.
- Selecting a replacement or changing video mode invalidates the corresponding confirmation. Changing videos also invalidates report association because the backend may create a new active submission. Unchanged successful videos remain reusable when only the report fails.
- Draft or receipt storage failure never displays a successful save/submission. Keep the page open, free site storage or download the recordings, and retry. Failed writes preserve the previous saved draft.
- Permission denial, missing devices, unplugged/failed selected sources and speech errors show actionable feedback. Stop/cancel remain available for cleanup while other controls are locked. Leaving, hiding the page or signing out stops camera, microphone and speech capture. Unsaved native takes may be cleared; explicit saved drafts survive.

## Integration points

- `useExamRecorder` / `lib/examRecorder.ts`: native `getUserMedia`, `MediaRecorder`, Web Audio RMS meter, true File MIME/size/duration/time and lifecycle cleanup. Selected device IDs become exact media constraints.
- `RecordingAnswerCard`: one take/speech context per whole exam or question, original File handoff and restored-preview URL ownership.
- `RecordingTranscript` / `useRecordingTranscript`: optional browser speech recognition, late final-result handling, typed fallback and stale-context cancellation. Recognition accuracy and a user's physical hardware require a human check.
- `SubmissionUpload`: existing-video/report selectors, checklist, per-file progress, explicit upload/review/submission and recovery controls.
- `lib/submissionUpload.ts`: upload → PUT → verify → explicit finalization state machine, context checks, immutable dispatch meaning, retained successes and duplicate prevention.
- `lib/submissionApi.ts` supplies the practice service and the authenticated adapter. Assigned exams request a signed `PUT` from `POST /UploadUrl`, transfer each file directly to R2, and confirm it with `POST /VerifyUpload`. After review, `POST /SubmitExam` saves a whole-exam response and `POST /SubmitQuestionExam` saves one video per question. R2 receives the signed URL and required transfer headers. [Upload and finalization contract](../api/student-cloud-submission.md)
- `lib/recordingDraft.ts`: actual IndexedDB File storage, incomplete/both-mode drafts, atomic replacement and actor/exam/question-list validation. Preview URLs and credentials are not stored.
- `lib/submissionReceiptStore.ts`: separate metadata-only, actor/exam-scoped demo receipts restored after refresh. Signed URLs and raw responses are stripped.

## Original integration dependencies (October 2026)

The original recorder used synthetic exam content and upload receipts while the student-safe content, private upload and finalization APIs were in development. The authenticated flow now uses the saved exam questions and submits whole-exam or per-question videos. [Current API and deployment contract](../api/student-cloud-submission.md)

## Design and evidence

The page retains the existing Figma-derived student response layout, local 414×190 idle SVG, colors/cards and native live/recorded video. New required controls and recovery states follow the same style. The reference is [student response node 10:175](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-175).

Automated browser verification uses genuine Chromium media/encoding/playback and IndexedDB with synthetic devices/accounts. A test-only recognizer supplies deterministic transcript events; it is not shipped. No real student recordings, credentials or remote speech-service claims appear in test evidence. The original October 26 native test decoded approximately 15.7 seconds of VP9 plus non-silent Opus. Combined implementation `96fd91e` passes **1,622 frontend tests**, lint/TypeScript, production/all-five review guards, and **15 local plus the same 15 hosted browser groups** at viewport widths of 1280, 375 and 320 px, with zero page errors or unexpected Auth/API requests. Backend/Frontend/Pages CI passed on that head; later documentation-only heads require their own checks. See the [final screenshots](../previews/exam-recording/README.md).

For local manual testing, use the public browser configuration in Git-ignored `frontend/.env.local`, run `npm run dev -- --host 0.0.0.0 --port 5173`, and open `/student/recording-demo`. Outside localhost use HTTPS for device access. Never put passwords, service keys or signed URLs in screenshots or project documentation.

References: [MDN camera/microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), [device enumeration](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices), [speech recognition and support limits](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition), [speaker output selection](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/setSinkId).
