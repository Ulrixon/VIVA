# Student feedback consumer · 16.2

My Exams uses the authenticated `GET /Exams` result to open `/student/exams/:examId/feedback` for the student's own active attempt. An attempt awaiting approval shows **Grading in progress**. The student route has no access to grading workspace data. On account or exam change the previous component unmounts and cancels its pending reads.

The permissions specification and the [submissions contract](submissions-contract.md) reserve `GET /Feedback` for the owner's approved results. A 16.1 implementation and exact JSON contract have not been published. The following is the proposed wire adapter used by the UI and its tests. It is isolated in `frontend/src/lib/studentFeedback.ts`.

```json
{
  "student_id": "11111111-1111-4111-8111-111111111111",
  "exam_id": "501",
  "submission_id": "21",
  "approved": true,
  "video": {"url": "https://storage.example.test/short-lived-video", "expires_at": "2026-12-01T12:15:00Z", "mime_type": "video/mp4"},
  "criteria": [{"criterion_id":"11","name":"Reasoning","score":"0","max_points":"4","comment":"Explain the mechanism.","evidence_start_ms":0}]
}
```

Send the submission ID as the query parameter and the session token as the bearer token. Identity comes from the session. The response must identify the student, exam and attempt. For pending grades, the UI drops all criterion, comment and video data; the API must also withhold those fields. `video: null` means no playable recording. Missing or null evidence timestamps have no jump control. A timestamp of zero seeks to the beginning. Link renewal uses the same student-authorized feedback endpoint.

Rahil’s remaining integration checks are owner/roster and final-approval enforcement on the server, the signed recording and expiry response, and confirmation of field names and timestamp units. The PR demo uses synthetic records. Open `/previews/sprint5/student-feedback/` in the development server or PR preview.

## Phone layout · 16.3

Below 760 px the page is one column: criteria first, then the recording. The video card is not boxed a second time, so it gets the full width. The back link, the evidence jumps and Retry feedback are at least 44 px tall.

An evidence jump seeks the video and, when the video is off screen, scrolls it to the middle of the screen (`frontend/src/lib/revealRecording.ts`). The scroll is smooth unless the student asked for reduced motion. A video that is already visible does not move, so the wide layout behaves as before.
