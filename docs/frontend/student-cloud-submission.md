# Student video/PDF review and cloud submission

Sign in as a student, open **My Exams → Record response**, and read the instructor's saved questions. Normal exams use real authenticated APIs. **Practice recording** is the separate simulated flow; it never substitutes for a denied or unavailable real exam.

## Student walkthrough

1. Record one video answering the exam, or choose an MP4/WebM from your device. Stop recording before continuing. Cloud submissions support one whole-exam video; separate question recordings remain available in practice only.
2. Choose the required PDF report. The limit is 500 MiB for video and 25 MiB for the PDF.
3. Select **Upload files**. The browser uploads directly to private R2 storage using temporary signed URLs. Video and report have independent progress/error states. A retry retains successful uploads and selected files; interrupted single PUTs restart that file, not a multipart offset.
4. In **Review and submit**, play the exact selected video and inspect the selected PDF. The native video has playback/volume/seeking/fullscreen controls. PDF preview includes **Open selected PDF** and **Download selected PDF** for browsers with limited inline viewing or a larger view. Replacing a file updates its preview and resets review confirmation.
5. After both files are verified, tick the review checkbox and choose **Submit answers**. Submitted appears only after the backend confirms an atomic video/PDF submission.
6. Return to **My Exams → Review submission**, or reload the exam page. The saved server submission is read again, with its cloud video, written-report actions and inline final PDF. Processing/transcription continues after submission confirmation.

Opening a file in another tab stops active camera/microphone/recognition work but preserves an already completed take and final recognized words. Leaving the recorder route still disposes resources. Preview URLs are released when files are replaced/removed or their owner unmounts, not when upload progress changes. **Save draft** remains local to this device and is separate from cloud submission.

## API flow

| Operation | Responsibility |
| --- | --- |
| `GET /StudentExam?exam_id=…` | Recheck student/course/roster/publication access, return saved instructions/prompts and current submission metadata. Never return sample answers, rubric or storage keys. |
| `POST /UploadUrl` | Check upload eligibility/type/size and return a signed R2 PUT URL plus signed upload token. |
| Browser `PUT` to R2 | Transfer file bytes and report native upload progress. No Supabase/Worker Bearer token or storage credential is sent to R2. |
| `POST /VerifyUpload` | Check ownership, eligibility and the actual stored file's size, MIME type and header. This creates no submission row. |
| `POST /SubmitExam` | Verify both owned same-exam tokens/files, make private final copies and atomically save the video/PDF pair. Identical retries return the canonical submission; a conflicting report is rejected. |
| `GET /Exams`, `/StudentExam`, `/IndividualSubmission` | Retrieve persistent submission status and authorized signed viewing links after reload. |

The backend's `uploaded`, `transcribing`, `ready_for_grading`, `error`, `graded` and `approved` states all represent an already recorded submission. Transcription failure is not a reason to send duplicate answers. A legacy video-only submission is shown honestly without claiming that it contains a report.

`VITE_API_BASE_URL` and Supabase's publishable browser configuration remain the existing public settings. Optional `VITE_R2_ACCOUNT_ID` selects the public account used for the strict signed-upload host allowlist; its default is this repository's configured development account. R2 write credentials, Supabase service credentials and the upload-token secret remain backend-only. Upload tokens and signed URLs are transient, never local demo receipts or application log messages.

## Rollout

1. Apply the additive [SubmitExam migration](../../database/migrations/2026-11-11-submit-exam.sql) to the target Supabase project. It adds durable upload identity columns/index and a service-only atomic function; it does not reset or backfill existing submissions.
2. Deploy the backend with existing `SUPABASE_SECRET_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `UPLOAD_TOKEN_SECRET` secrets and recordings/reports R2 bindings. Deploy the frontend only after the three new API routes are available.
3. Verify the Pages origin is allowed by the existing API and R2 PUT/GET CORS rules. No new bucket, paid plan, queue, compute instance or secret is required by this change.
4. Test with a small isolated synthetic exam/student: video + report upload, final confirmation, refresh/readback and duplicate retry. Remove only those test fixtures after verification.

Private final keys prevent a still-valid staging PUT URL from changing submitted work. Copies temporarily add storage/operation usage. Known-unlinked attempt copies are removed on safe failures/confirmed losing retries; uncertain database outcomes retain files to avoid deleting committed evidence. Retention cleanup must check database references. Do not add a blanket `uploads/` deletion rule: legacy `/CompleteUpload` submissions may still point there.

Rollback: revert the frontend/backend changes together. The additive columns/function can remain installed; existing `/CompleteUpload` behavior is preserved. Do not remove final objects or alter existing student submissions as part of a code rollback.

Development acceptance on November 11, 2026: the additive migration is installed and backend `3fba84e` is deployed. The [verification report](../previews/student-cloud-submission/cloud-verification.json) confirms real upload/finalization, replay, signed-file hash readback, staging immutability and Pages-origin CORS/range support. All isolated fixtures were removed. The frontend still requires PR review/merge/deployment before the production Pages site receives these changes.

Review: [PR #66](https://github.com/Ulrixon/VIVA/pull/66) contains the implementation, screenshots and cloud acceptance report. Its Pages preview is `https://pr-66.viva-dev.pages.dev/student` after the PR deployment passes. Sign in with your own eligible student account; test credentials and synthetic live fixtures are not retained. Task 11.6 is reviewed independently in [PR #65](https://github.com/Ulrixon/VIVA/pull/65).
