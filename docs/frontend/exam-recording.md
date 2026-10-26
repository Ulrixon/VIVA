# Student browser recording — task 9.5

Review build: [draft PR #39](https://github.com/Ulrixon/VIVA/pull/39), [HTTPS student practice recorder](https://pr-39.viva-dev.pages.dev/student/recording-demo). Student sign-in is required; the preview supplies no password/session. Source remains on the feature branch until reviewed and merged. Implementation `9dc6687` passed Backend/Frontend/Pages CI and all12 HTTPS native-browser groups, including a15.749second VP9+non-silentOpus recording, secure context, exact local SVG and mobile button/layout checks. Tests use synthetic devices and intercepted Auth/API; physical-device review remains manual.

Sign in as a **student**, then choose **Practice recording** in the sidebar (mobile: header navigation). This opens `/student/recording-demo` with sample questions. It uses the real recorder and no exam backend. Alternatively choose **My Exams → Record response** on an eligible exam with no existing submission; `/student/exams/:examId/record` rechecks the student's real authenticated `GET /Exams` before showing mock questions.

The two routes are distinct. Failure to load a real exam never falls back to practice. Student-only role guards and actor/exam/mode keys prevent the previous account or exam's recording from being reused. The page visibly labels the mock content; it does not call the instructor-only content endpoint or show its sample answers/rubric.

## Manual demo

Run `npm run dev -- --host 0.0.0.0 --port 5173` in `frontend/`, with the public browser configuration from the frontend README in Git-ignored `.env.local`. Open `http://localhost:5173/student/recording-demo` and sign in with a student account. Use an HTTPS Pages URL when testing outside localhost. If a long-running local Vite server shows an older UI, restart it with `--force`.

1. Open **Practice recording**. Confirm timer `00:00`, microphone off and no camera permission request before pressing Record.
2. Press **Record**, allow both camera and microphone, and speak for approximately 15 seconds. The timer advances and the live microphone bars respond to actual sound. Record cannot start a second simultaneous session.
3. Press **Stop**. The devices turn off while the final video data is prepared. Press play in the recorded preview and listen to the audio. The **Your recording** card shows the actual filename, MIME type (including codecs), bytes/size and elapsed duration. **Download recording** saves a local copy.
4. Press **Re-record**. The old preview and selected take disappear immediately and the timer resets. Record different content, stop and play it. Only the new take is selected and downloadable.
5. Start another take, then navigate to **My Exams**, sign out, or hide/leave the page. Camera/microphone tracks, audio analysis, timers and unused object URLs are released. Returning does not restart capture automatically. Local takes are deliberately cleared when leaving/hiding; download a copy first if needed.
6. Deny permission and try again. Check the clear error and working retry control. During a pending permission prompt use **Cancel recording**; a late permission result must not leave either device running. Unsupported browsers show an explanation with disabled recording controls.

No recording is uploaded, no report is attached and the exam never becomes Submitted in this task. Questions/instructions are synthetic even when the exam list's title/eligibility come from the real API. Use approved or synthetic content for demos.

## Recording and handoff

- `useExamRecorder()` owns the current media stream and latest `RecordedExamTake`. `ExamRecorder` renders the controls/preview; the same `recorder.take` is passed to the page's selection card.
- `RecordedExamTake` contains the **original `File`**, `previewUrl`, actual `mimeType`, `sizeBytes`, monotonic `durationMs` and `recordedAt`. Task9.6 can consume `take.file` directly alongside those metadata fields without another capture or encoding step. Treat `take === null` as clearing the upload selection; bind it to the current student/exam, and never retain a previous take after re-recording.
- A recording covers the whole exam, consistent with the current one-video-per-submission contract. MIME selection uses runtime support checks and retains the recorder's actual result. Supported containers are WebM/MP4; the 500MiB limit is exactly524288000bytes from the reviewed upload contract. Oversized/empty/failed takes are discarded with an error.
- `getUserMedia({video:true,audio:true})` and `MediaRecorder` capture actual media. A Web Audio analyser computes RMS from microphone PCM samples for the meter. Muted live preview prevents speaker feedback; recorded playback has normal audible controls.
- Stop waits for final `dataavailable` followed by `stop` before publishing a File. Permission/start/finalization timeouts, stale-event guards, duplicate-start locks and StrictMode-safe activation/cleanup handle interrupted sessions. A late cancelled device stream is stopped immediately.
- Media, blob URLs and mock metadata stay in page memory; they are not written to localStorage, IndexedDB, the database or R2. Existing Supabase login session storage is independent. The recorder has no storage credentials.

The later [upload contract](../api/upload-contract.md) specifies **POST `/UploadUrl`** and **POST `/CompleteUpload`**; the older backlog's GET method is historical. This feature calls neither endpoint. Report upload, progress/retry/finalization (9.6), 500MB upload testing (9.7) and the Video.js grader player (11.4) remain separate tasks.

## Design and verification

The visual reference is [Figma's student response screen, node10:175](https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-175), especially recorder node10:219. It reuses the existing AppShell, blue/teal palette, typography scale, cards, video/control split and metadata sidebar. The original414×190 participant SVG is a local idle placeholder, replaced by dynamic camera/video content. Native playback controls, Stop instead of the illustration's Pause, error/cancellation states, a count-up timer and all-exam prompts implement this task's functional requirements. Written-report/Submit controls belong to9.6 and are not represented as working controls here. This is a task-scoped adaptation, not a replacement of the entire illustrated application shell.

Local frontend checks: **1,391 tests**, lint/TypeScript and ordinary production/all-five review artifact guards pass. Native Chromium verification used synthetic camera/microphone devices with the real `getUserMedia`, `MediaRecorder`, Web Audio and playback implementations: the first file decoded to15.68seconds of VP9 video + non-silent Opus audio; meter/timer responded; a different second take was the sole selection and the old URL was revoked. Permission/capability failures, late permission cancellation, navigation/sign-out/visibility cleanup and1280/375/320 layouts passed. These are real media-API tests with synthetic devices, not proof of a specific user's physical camera/microphone or a hosted submission.

Implementation references: [MDN getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), [MediaRecorder](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder), [final dataavailable event](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/dataavailable_event), and [analyser PCM samples](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getFloatTimeDomainData).
