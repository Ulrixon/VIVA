# Assigned exam question videos

## 2026-11-22

The student asked to restore per-question video submission. At main `4e5c12f`, only practice offered that mode. Branch `feat/assigned-exam-question-videos` implements it for an assigned, published exam. The student can mix selected files and camera recordings, save the draft, and submit all answers with one PDF. [PR #90](https://github.com/Ulrixon/VIVA/pull/90)

The shared contract keeps each verified original immutable and saves its question ID in exam order in the same SQL transaction as the attempt. This makes the original clips available immediately and preserves their meaning when questions are later edited. Discovery assembles one MP4 and sends that same timeline to WhisperX so existing grading, transcript and citation timestamps stay aligned. Existing whole-exam attempts continue to use the original submission route. [API contract](../../docs/api/student-cloud-submission.md)

## Verification and release

- Passed 2,465 frontend tests, 1,811 backend tests, 310 SQL tests and 34 transcriber tests. Production frontend build and lint completed.
- A compiled-browser run at 1366 × 900 used a synthetic signed-in student, the FastAPI application, the SQL schema on PGlite and a local R2 stand-in. It selected an MP4, recorded a camera WebM, restored a draft, retried an interrupted PDF without resending the videos, submitted, and reopened the question links. A separate whole-exam submission passed.
- The same run used the worker claim and result routes, real FFmpeg assembly and a conditional upload of the resulting MP4. Transcript persistence used synthetic aligned words. This is local integration evidence.
- Hosted acceptance requires schema section 33, the recordings bucket CORS change, the compatible Discovery worker image, the Worker API and Pages. Existing bucket keys and signed URLs stay private. [Rollout and screenshots](../../docs/frontend/student-cloud-submission.md)
