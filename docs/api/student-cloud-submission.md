# Student-safe exam content and atomic submission

This additive API extends the existing `/UploadUrl` and `/CompleteUpload` contract. Legacy video completion remains compatible. All three routes require an active authenticated **student** account; identity comes from the verified session, never a supplied student ID.

The existing `GET /StudentExam` content contract remains unchanged. The richer submission context has its own `GET /StudentExamSubmission` route so existing clients retain their response shape. Atomic clients send `finalization: "atomic"` to `/UploadUrl`, allowing the PDF to be staged before a video submission exists. The default `"legacy"` mode keeps the video-first report rule. Both modes retain the same authentication, eligibility, deadline, type and size checks.

## GET /StudentExamSubmission

Query: `exam_id`, a positive decimal BIGINT string. Response uses snake_case:

```json
{
  "student_id": "11111111-1111-4111-8111-111111111111",
  "exam_id": "41", "course_id": "12", "title": "Synthetic exam",
  "due_at": null, "instructions": "Explain your reasoning.",
  "allow_multiple_attempts": false, "can_submit": true,
  "questions": [{"question_id": "71", "prompt": "Explain stacks."}],
  "submission": null
}
```

A saved `submission` contains `submission_id`, actual `status`, timezone-aware `submitted_at`, and `has_report`. Only actively rostered, enrolled students may read published content. Eligibility is checked again after bounded content reads. Questions use saved IDs/order; sample answers, rubric, profiles and R2 keys are excluded. Empty questions block a new response, but an existing saved submission remains reviewable with `can_submit=false`. Responses are `Cache-Control: no-store`.

## POST /VerifyUpload

Body: `{"uploadId":"<signed upload token>"}`. Response uses camelCase:

```json
{"uploadId":"<same token>","kind":"report","status":"verified","sizeBytes":1234,"contentType":"application/pdf","verifiedAt":"2026-11-11T12:00:00Z"}
```

The token binds owner, exam, kind, type, byte count, staging key and expiry. The backend rechecks eligibility and bounded R2 bytes/metadata. Verification is nonmutating: it returns **no submission ID**, links no attachment and does not start transcription.

## POST /SubmitExam

Body: `{"videoUploadId":"<video token>","reportUploadId":"<PDF token>"}`. Both are required, owned by the caller and for the same exam. Response:

```json
{"submissionId":"99","examId":"41","studentId":"11111111-1111-4111-8111-111111111111","status":"uploaded","submittedAt":"2026-11-11T12:00:00Z","videoUploadId":"<same video token>","reportUploadId":"<same report token>","replay":false}
```

The backend re-verifies actual objects and uses conditional source-ETag copies into unique private final keys. Browser PUT grants cannot target those final keys. Only after both copies are verified does `viva_submit_exam` atomically link the pair, rechecking account, enrollment, roster, publication, deadline and attempt rules. Failed report/copy verification creates no active submission.

Source-pair identity is durable. Replaying the same pair returns the same submission and current processing state; a different report for the same submitted video returns 409 `submission_upload_conflict`. An authorized committed replay is resolved before storage/deadline checks. Token expiry still applies; normal saved-work reads remain available after upload tokens expire. A legacy-completed video cannot be submitted again through this path.

401/403 deny authentication/permission, 404 rejects missing/invalid uploads or exams, 410 requires renewed upload access, 422 rejects missing/changed/wrong-sized/wrong-type file bytes, 409 rejects single-attempt/conflicting finalization, and 503 reports unavailable storage/database. Messages are fixed and do not echo credential-bearing URLs or tokens. Retry errors never count as backend confirmation.

Deployment requires [schema section 27's additive migration](../../database/migrations/2026-11-11-submit-exam.sql). `anon` and `authenticated` cannot execute the new database function; backend `service_role` is its caller. No browser table-write grants are added.

The November 16 integration also preserves main's legacy report attachment function while preventing it from replacing the PDF in an atomic submission. For an older atomic pair without a report timestamp, replay uses its original commit timestamp without modifying the saved row. Reapply the updated additive migration even if the November 11 version was installed; deploy the updated backend before the frontend. The earlier hosted acceptance report covers the November 11 revision, not this integration.

## Per-question videos

For each saved question, send its decimal-string `questionId` with `kind: "video"` and `finalization: "atomic"` to `POST /UploadUrl`. Send the returned headers with the PUT, including `If-None-Match: *`. R2 creates each clip once. A retry that receives 412 can proceed to verification of the object at the same key. [Cloudflare R2 conditional writes](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)

`POST /VerifyUpload` checks the actual file and returns an additional opaque `questionReceipt` bound to that student, exam, question, immutable object, size and expiry. After verifying all clips and the PDF, call `POST /SubmitQuestionExam` in exam question order.

```json
{"questionReceipts":["<verified question 1>","<verified question 2>"],"reportUploadId":"<report upload token>"}
```

The response includes `questionIds` in the saved order, `submissionId`, `examId`, `studentId`, `submittedAt`, `status`, `reportUploadId` and `replay`. Section 33 validates complete question coverage inside the submission transaction. Stale question IDs return 409. Missing verification, repeated IDs, mixed exams, another account’s uploads or more than 500 MiB of video cannot create a submission. An identical retry retrieves the first receipt, including after the exam closes while the tokens are valid.

The authorized `GET /IndividualSubmission` adds a `question_videos` array of `{question_id, url, expires_at}` for these attempts. Each original is playable immediately. The combined `video` is null while processing or after transcription failure. The Discovery worker uses ordered signed reads and a create-only signed PUT to produce one MP4 for the grader and WhisperX. Ordinary whole-exam submissions keep their existing request and response shapes.
