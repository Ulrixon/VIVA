# Student video/PDF review and cloud submission

Sign in as a student and open **My Exams**. **How to submit an exam** shows the sequence and offers **Try a practice submission**. Practice uses sample questions and keeps its receipt in your browser. Choose **Open exam** on an assigned exam to submit to your instructor.

## Student walkthrough

1. In **Prepare response**, read the questions. Record and stop your answer, then choose **Continue to upload**. If your video is ready, open **Upload and submit** directly. You can return to the questions and keep your selections. Assigned exams on this version accept one whole-exam video. Practice also supports separate question recordings.
2. Use your recording or choose an MP4/WebM up to 500 MiB. Choose the required PDF report up to 25 MiB. The **Next step** message identifies the next missing item. **Save draft** keeps your work on this device if you need to leave.
3. Select **Upload files**. The browser uploads directly to private R2 storage using temporary signed URLs. Video and report have independent progress/error states. A retry retains successful uploads and selected files; interrupted single PUTs restart that file, not a multipart offset.
4. After verification, focus moves to **Review and submit**. Play the selected video and inspect the PDF. The native video has playback/volume/seeking/fullscreen controls. PDF preview includes **Open selected PDF** and **Download selected PDF** for browsers with limited inline viewing or a larger view. Replacing a file updates its preview and resets review confirmation.
5. After both files are verified, tick the review checkbox and choose **Submit answers**. Submitted appears only after the backend confirms an atomic video/PDF submission.
6. Return to **My Exams → Review submission**, or reload the exam page. The saved server submission is read again, with its cloud video, written-report actions and inline final PDF. Processing/transcription continues after submission confirmation.

The screenshots follow a sample exam through the signed-in student screens. [My Exams guide](../previews/student-submission-walkthrough/home.png) · [Desktop upload](../previews/student-submission-walkthrough/after.png) · [Mobile upload](../previews/student-submission-walkthrough/mobile.png) · [Final review](../previews/student-submission-walkthrough/review.png)

Opening a file in another tab stops active camera/microphone/recognition work but preserves an already stopped take and its final recognized words. A take still finishing after Stop can complete while hidden; capture still in progress is discarded. Leaving the recorder route disposes resources. Preview URLs are released when files are replaced/removed or their owner unmounts, not when upload progress changes. **Save draft** remains local to this device and is separate from cloud submission.

## API flow

| Operation | Responsibility |
| --- | --- |
| `GET /StudentExamSubmission?exam_id=…` | Recheck student/course/roster/publication access, return saved instructions/prompts and current submission metadata. Never return sample answers, rubric or storage keys. |
| `POST /UploadUrl` | Check upload eligibility/type/size and return a signed R2 PUT URL plus signed upload token. |
| Browser `PUT` to R2 | Transfer file bytes and report native upload progress. No Supabase/Worker Bearer token or storage credential is sent to R2. |
| `POST /VerifyUpload` | Check ownership, eligibility and the actual stored file's size, MIME type and header. This creates no submission row. |
| `POST /SubmitExam` | Verify both owned same-exam tokens/files, make private final copies and atomically save the video/PDF pair. Identical retries return the canonical submission; a conflicting report is rejected. |
| `GET /Exams`, `/StudentExamSubmission`, `/IndividualSubmission` | Retrieve persistent submission status and authorized signed viewing links after reload. |

The backend's `uploaded`, `transcribing`, `ready_for_grading`, `error`, `graded` and `approved` states all represent an already recorded submission. Transcription failure is not a reason to send duplicate answers. A legacy video-only submission is shown honestly without claiming that it contains a report.

`VITE_API_BASE_URL` and Supabase's publishable browser configuration remain the existing public settings. `VITE_R2_UPLOAD_HOSTS` accepts comma-separated public R2 hostnames and takes precedence over `VITE_R2_ACCOUNT_ID`. When the host setting is empty, the account setting or this repository's configured development account supplies the strict upload allowlist. Invalid configuration disables real uploads; it never enables simulated submission on normal exams. R2 write credentials, Supabase service credentials and the upload-token secret remain backend-only. Upload tokens and signed URLs are transient, never local demo receipts or application log messages.

## Rollout

1. Apply the updated additive [SubmitExam migration (section 27)](../../database/migrations/2026-11-11-submit-exam.sql) to the target Supabase project, even if its November 11 version was installed. It adds durable upload identity columns/index and service-only atomic functions, and prevents legacy report replacement of an atomic pair; it does not reset or backfill existing submissions.
2. Deploy the backend with existing `SUPABASE_SECRET_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `UPLOAD_TOKEN_SECRET` secrets and recordings/reports R2 bindings. Deploy the frontend only after the three new API routes are available.
3. Verify the Pages origin is allowed by the existing API and R2 PUT/GET CORS rules. No new bucket, paid plan, queue, compute instance or secret is required by this change.
4. Test with a small isolated synthetic exam/student: video + report upload, final confirmation, refresh/readback and duplicate retry. Remove only those test fixtures after verification.

Private final keys prevent a still-valid staging PUT URL from changing submitted work. Copies temporarily add storage/operation usage. Known-unlinked attempt copies are removed on safe failures/confirmed losing retries; uncertain database outcomes retain files to avoid deleting committed evidence. Retention cleanup must check database references. Do not add a blanket `uploads/` deletion rule: legacy `/CompleteUpload` submissions may still point there.

Rollback: revert the frontend/backend changes together. The additive columns/function can remain installed; existing `/CompleteUpload` behavior is preserved. Do not remove final objects or alter existing student submissions as part of a code rollback.

Historical development acceptance on November 11, 2026: that revision's additive migration was installed and backend `3fba84e` was deployed. The [verification report](../previews/student-cloud-submission/cloud-verification.json) confirms real upload/finalization, replay, signed-file hash readback, staging immutability and Pages-origin CORS/range support for that revision. All isolated fixtures were removed. The November 16 main integration adds `/StudentExamSubmission`, explicit atomic upload grants and the updated legacy-report guard; those changes require the rollout above and fresh hosted acceptance. They have not been deployed as part of resolving PR conflicts.

Review: [PR #66](https://github.com/Ulrixon/VIVA/pull/66) contains the implementation, screenshots and cloud acceptance report. Its Pages preview is `https://pr-66.viva-dev.pages.dev/student` after the PR deployment passes. Sign in with your own eligible student account; test credentials and synthetic live fixtures are not retained. Task 11.6 is reviewed independently in [PR #65](https://github.com/Ulrixon/VIVA/pull/65).
