# Student video/PDF review and cloud submission

Sign in as a student and open **My Exams**. **How to submit an exam** shows the sequence and offers **Try a practice submission**. Practice uses sample questions and keeps its receipt in your browser. Choose **Open exam** on an assigned exam to submit to your instructor.

## Student walkthrough

1. In **Prepare response**, read the questions. Choose **One video for the whole exam** or **Separate video for each question**. In separate-video mode, choose **Answer question 1** (or another question) to jump to its recording controls, then choose **Record** when ready. You can also open **Upload and submit** to select existing files. You can return to the questions with your selections intact.
2. Select your MP4/WebM files and one PDF report. In question mode each file belongs to its numbered question. Removing a selected file restores the recording for that question if one exists. Videos together can total up to 500 MiB and the PDF can be up to 25 MiB. **Save draft** keeps your work on this device.
3. Select **Upload files**. The browser uploads directly to private R2 storage using temporary signed URLs. Video and report have independent progress/error states. A retry retains successful uploads and selected files; interrupted single PUTs restart that file, not a multipart offset.
4. After verification, focus moves to **Review and submit**. Play each selected video and inspect the PDF. The native video has playback/volume/seeking/fullscreen controls. PDF preview includes **Open selected PDF** and **Download selected PDF** for browsers with limited inline viewing or a larger view. Replacing a file updates its preview and resets review confirmation.
5. After every file is verified, tick the review checkbox and choose **Submit answers**. Submitted appears when the backend has saved the PDF and the complete set of answers together.
6. Return to **My Exams → Review submission**, or reload the exam page. The saved server submission is read again, with its cloud video, written-report actions and inline final PDF. Processing/transcription continues after submission confirmation.

The screenshots follow a sample exam through the signed-in student screens. [My Exams guide](../previews/student-submission-walkthrough/home.png) · [Desktop upload](../previews/student-submission-walkthrough/after.png) · [Mobile upload](../previews/student-submission-walkthrough/mobile.png) · [Final review](../previews/student-submission-walkthrough/review.png)

For separate answers, **Question videos** opens each saved clip as soon as submission is confirmed. Use **Refresh question video links** if a link expires. The grader can open the same clips. Once processing finishes, the main player and transcript use a continuous video in the saved question order.

The screenshots show a synthetic assigned exam with two answers. Question 1 uses a selected MP4 and question 2 uses a camera recording. [Recording-mode selector](../previews/student-cloud-submission/question-video-workspace.png) · [Per-question file controls](../previews/student-cloud-submission/question-video-selection.png) · [Saved question videos](../previews/student-cloud-submission/question-video-review.png)

Opening a file in another tab stops active camera/microphone/recognition work but preserves an already stopped take and its final recognized words. A take still finishing after Stop can complete while hidden; capture still in progress is discarded. Leaving the recorder route disposes resources. Preview URLs are released when files are replaced/removed or their owner unmounts, not when upload progress changes. **Save draft** remains local to this device and is separate from cloud submission.

## API flow

| Operation | Responsibility |
| --- | --- |
| `GET /StudentExamSubmission?exam_id=…` | Recheck student/course/roster/publication access, return saved instructions/prompts and current submission metadata. Never return sample answers, rubric or storage keys. |
| `POST /UploadUrl` | Check upload eligibility/type/size and return a signed R2 PUT URL plus signed upload token. |
| Browser `PUT` to R2 | Transfer file bytes and report native upload progress. No Supabase/Worker Bearer token or storage credential is sent to R2. |
| `POST /VerifyUpload` | Check ownership, eligibility and the actual stored file's size, MIME type and header. This creates no submission row. |
| `POST /SubmitExam` | Verify both owned same-exam tokens/files, make private final copies and atomically save the video/PDF pair. Identical retries return the canonical submission; a conflicting report is rejected. |
| `POST /SubmitQuestionExam` | Check the verified clips against the exam’s saved questions and commit the ordered clips and PDF as one attempt. |
| `GET /Exams`, `/StudentExamSubmission`, `/IndividualSubmission` | Retrieve persistent submission status and authorized signed viewing links after reload. |

The backend's `uploaded`, `transcribing`, `ready_for_grading`, `error`, `graded` and `approved` states all represent an already recorded submission. Transcription failure is not a reason to send duplicate answers. A legacy video-only submission is shown honestly without claiming that it contains a report.

`VITE_API_BASE_URL` and Supabase's publishable browser configuration remain the existing public settings. `VITE_R2_UPLOAD_HOSTS` accepts comma-separated public R2 hostnames and takes precedence over `VITE_R2_ACCOUNT_ID`. When the host setting is empty, the account setting or this repository's configured development account supplies the strict upload allowlist. Invalid configuration disables real uploads; it never enables simulated submission on normal exams. R2 write credentials, Supabase service credentials and the upload-token secret remain backend-only. Upload tokens and signed URLs are transient, never local demo receipts or application log messages.

## Rollout

1. Apply the updated [SubmitExam migration (section 27)](../../database/migrations/2026-11-11-submit-exam.sql) and the [question-video migration (section 33)](../../database/migrations/2026-11-22-question-videos.sql) to the target Supabase project. Section 33 saves the ordered clip list with the submission. Both migrations are additive.
2. Apply the Terraform change that allows `If-None-Match` on recording-bucket PUTs. Verify that the Pages origin is allowed by the API and by the R2 PUT and GET rules.
3. Roll out the updated Discovery transcriber, then the backend with its existing Supabase and R2 configuration, then the frontend. A Pages PR preview deploys the frontend only.
4. With an isolated student and assigned exam, submit two different question clips and a PDF. Reload, play both clips, and check the combined video and transcript once processing finishes. Also exercise a whole-exam submission and a retry. Remove only the test fixtures afterward.

Private final keys prevent a still-valid staging PUT URL from changing submitted work. Copies temporarily add storage/operation usage. Known-unlinked attempt copies are removed on safe failures/confirmed losing retries; uncertain database outcomes retain files to avoid deleting committed evidence. Retention cleanup must check database references. Do not add a blanket `uploads/` deletion rule: legacy `/CompleteUpload` submissions may still point there.

To stop new per-question attempts, roll back the frontend first. Keep the compatible backend, schema and transcriber in place to finish processing and serve already submitted clips. Retention jobs must preserve referenced `question-videos/` objects as well as the combined playback MP4.

Historical development acceptance on November 11, 2026: that revision's additive migration was installed and backend `3fba84e` was deployed. The [verification report](../previews/student-cloud-submission/cloud-verification.json) confirms real upload/finalization, replay, signed-file hash readback, staging immutability and Pages-origin CORS/range support for that revision. All isolated fixtures were removed. The November 16 main integration adds `/StudentExamSubmission`, explicit atomic upload grants and the updated legacy-report guard; those changes require the rollout above and fresh hosted acceptance. They have not been deployed as part of resolving PR conflicts.

Review: [PR #66](https://github.com/Ulrixon/VIVA/pull/66) contains the implementation, screenshots and cloud acceptance report. Its Pages preview is `https://pr-66.viva-dev.pages.dev/student` after the PR deployment passes. Sign in with your own eligible student account; test credentials and synthetic live fixtures are not retained. Task 11.6 is reviewed independently in [PR #65](https://github.com/Ulrixon/VIVA/pull/65).
