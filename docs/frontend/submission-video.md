# Instructor submissions and video playback — task 11.4

Current update (2026-11-09): normal instructor review now uses the real submissions API. Task 11.5 extends its details view into the [grading workspace](grading-workspace.md), with a new grader-only rubric/context read while preserving main’s `/Transcript` and speaker-swap controls. The older mock-flow descriptions below document the isolated 11.4 preview and its historical verification; they do not describe the current authenticated workspace or establish hosted deployment of 11.5.

[PR #45](https://github.com/Ulrixon/VIVA/pull/45), built on the merged player PR #44, adds an instructor submissions overview, individual video/PDF review, and a reusable Video.js player. **The instructor review backend is intentionally mocked for now, as requested.** Its exams, students, status records and work samples are synthetic, read-only examples. They are independent of the student recorder’s local demo receipts; actual student-to-instructor persistence needs the backend.

## Instructor navigation

1. Sign in as an instructor and choose **Submissions** in the persistent left sidebar (`/instructor/submissions`). On narrow screens its label is **Review**.
2. Choose an exam. **Algorithms oral exam** has eight rostered students: six submitted, two not submitted, and one submitted video with a processing failure. **Practice oral exam** has eight students with no submissions. **Empty roster exam** has no students.
3. Review counts, search by name/email, and filter **All students**, **Submitted**, **Not submitted**, or **Needs attention**. Uploaded, transcribing, ready for review, graded, approved and processing-failed records all count as submitted: a later processing failure does not mean a student failed to submit. Under **By status** (task 11.3), filter by one exact status; each option shows its count. A processing failure shows its `error_message` under the status. The exam, filter and search are kept in the URL (`?exam=501&status=error&q=amber`), so they survive **Grade submission** → **Back**, a reload or a shared link.
4. Press a student’s **Grade submission** button to open `/instructor/submissions/21?exam=501`. Each detail displays the student, exam, submission state/upload time, actual sample video and optional PDF report. Approved work opens read-only through **View approved work**. A student without work has **Awaiting submission** instead of an action that invents a submission.
5. Play the video, select a speed, seek, adjust volume or open fullscreen. **Open PDF report**, **Download PDF report**, and **Refresh report link** work for attached reports; missing reports have an explicit state.
6. **Back to student submissions** returns to the correct exam. If a copied URL contains the wrong exam query, the detail response reconciles the link to its actual exam. Existing Builder/roster drafts and operation locks remain intact across instructor sidebar navigation.

The demo service has no real student-data reads, storage writes, grades or submission mutations. It fetches two small shared synthetic MP4 assets, keeps cached Blobs and issues fresh local object URLs for mock viewing grants. It generates valid PDF samples locally. Resources are revoked on review cleanup. Every instructor sees the same labelled example data; this is not a live class roster.

**Refresh exams** and **Refresh submissions** reload the mock responses. Going offline and refreshing gives a clear error and **Retry**; failed roster/submission reads never infer that everyone is unsubmitted. Invalid IDs, unavailable videos, missing reports and download errors have explicit recovery paths.

## Final grades — task 12.4

Instructors open **Final grade approval for this exam**, above the student list on `/instructor/submissions`. The panel uses `GET /GradeApproval` and `POST /ApproveGrades` ([contract](../api/grade-approval-contract.md)).

- **Not approved:** shows how many submissions are fully scored, lists each unfinished one with its status and a **Grade submission** button, and shows the totals so far. **Approve final grades…** stays disabled until every submission is fully scored by its main grader.
- **Approve:** asks first, and says that scores lock, students can no longer submit, and rostered students without a submission get no grade. Cancel changes nothing.
- **Approved:** shows who approved and when, and the final total for each student. The student list reloads, so every graded submission shows **Approved**.
- If approval fails or the result is unknown, the panel reloads the state from the server and says so; it never assumes success.

TAs cannot approve; the panel appears only when the page has an approval service (normal sign-in or the demo backend).

**Export (task 15.3):** after approval the panel shows **Export Canvas CSV** and **Export comments CSV**. Each downloads `GET /ExportGrades` as `viva-exam-<exam_id>-canvas.csv` or `-comments.csv`. Import the Canvas file in Canvas under **Grades → Import**; Canvas cannot import comments, so they are in the second file (with a byte order mark, so Excel reads it as UTF-8). Before approval the panel only says export becomes available after approval. A refused or unverifiable download shows a message and saves nothing.

In the demo backend (`/previews/submission-video/#overview`), **Algorithms oral exam** shows unfinished grading, and **Graded oral exam** has four fully scored submissions that can be approved and then exported. Demo approvals last until the page reloads; demo CSV files are built in the browser.

## Preview without login

Open the [hosted class overview](https://pr-45.viva-dev.pages.dev/previews/submission-video/#overview), or the [player recovery demo](https://pr-45.viva-dev.pages.dev/previews/submission-video/), after the latest Pages run succeeds. The overview reuses the actual instructor page inside an isolated router; no account or backend is needed.

Locally, run `npm ci` and `npm run dev` in `frontend/`, then open **http://localhost:5173/previews/submission-video/#overview**. To review the compiled artifact:

```bash
VIVA_SUBMISSION_VIDEO_PREVIEW=true npm run build
node scripts/check-submission-video-preview-build.mjs preview
npm run preview
```

Open **http://localhost:4173/previews/submission-video/#overview**. The standalone overview/recovery entry and its fault controls are included only in PR artifacts. The normal authenticated instructor mock flow and its shared sample media remain in ordinary builds until the backend is connected; this is intentional, rather than a fallback after a failed real request.

## Video controls and signed-link recovery

The reusable Video.js player provides play/pause, seeking, volume, fullscreen and **0.5, 0.75, 1, 1.25, 1.5 and 2×** speeds. Seek and volume controls remain available at narrow widths instead of being hidden by library defaults. A ref exposes `getCurrentTime()`, `seekTo(seconds)` and `refreshViewingLink()` for later transcript/evidence navigation; this change does not build the full rubric/transcript workspace.

At link replacement it snapshots time, speed and paused/playing state. Once new source metadata loads, it restores them and resumes only if previously playing. Browser autoplay rejection asks the grader to press Play. Expiry during playback, expired Play/seek and media network/source failure request a replacement through the injected loader. Paused expiry waits for user intent to avoid unused renewal requests.

One automatic recovery is allowed per failure incident. Another immediate media failure stops and offers an explicit retry. Successful playback progress permits recovery from a later incident. API/media loading has bounded timeouts. **401/403** removes the source and stops retries; **404** and absent videos have clear terminal states. Submission changes/unmount cancel requests and timers, remove listeners and dispose Video.js; late metadata/play/pause events cannot revive a failed or replaced source.

Reports open in a new tab or download through an explicit GET with credentials omitted, a 25 MiB bound and PDF-header validation. Expired report links must be refreshed; a report access denial removes the player/report. Report refresh uses the same detail read, without resetting video playback. Signed URLs are transient and are not logged, stored or placed in error messages; application bearer tokens never go to media storage.

### Recovery presentation

1. Use **Player link recovery demo**, press Play, choose **1.5×**, and seek to approximately seven seconds.
2. Press **Use a 5-second viewing link**. The request counter advances once for the short grant and again on expiry, with no page reload and preserved playback.
3. Pause and manually refresh; time and speed are retained and playback stays paused.
4. Try a network failure and Retry, access denied (requests stop), missing video, or **Video transfer/playback failure** (deliberately invalid sample bytes, one automatic renewal, then explicit recovery).
5. Switch submissions, unmount/mount, and use the time/seek ref buttons. These controls change only the demo.

This Pages deployment returned HTTP 200 to byte-range requests, and Chromium treated its HTTP fixtures as non-seekable. The mock service therefore fetches these small samples into browser object URLs. Real signed HTTPS/R2 playback remains direct and requires range support and GET/HEAD CORS.

## Real API integration remains pending

The [submission read contract](../api/submissions-contract.md) defines `GET /IndividualSubmission?submission_id=…` and renews links by calling that same endpoint. `createSubmissionPlaybackApi` and `createSubmissionWorkApi` validate its snake_case response, exact ID, BIGINT strings, timestamps and HTTPS video/report URLs. Extensionless MP4/WebM links without a MIME field work through a native-format source-selection hint; actual response bytes determine decoding. The URL is not rewritten or probed with extra requests.

The shared signed-in reader at `/grader/submissions` and `/grader/submissions/:id` retains the authenticated real adapter. TA is a course role rather than a separate global login role; backend checks decide instructor, assigned-TA or owning-student access. There is no mock fallback on that real reader. The instructor overview instead deliberately selects the mock adapter at its composition boundary.

Current main `332ae4e` still has no `/IndividualSubmission` or `/ClassSubmissions` implementation. To activate real class review, provide authorized exam/roster/active-submission reads, wire the `SubmissionReviewApi` interface to the agreed class/roster endpoints, and inject the work adapter with the current actor’s token. The backend must enforce course and submission access on every viewing-link issue/refresh, and private R2 must support signed GET, byte ranges and the correct CORS origins. Verify instructor/TA permission boundaries, real report linkage and fresh hosted reads before calling the real workflow complete. This PR deploys no backend/SQL changes or student media.

## Verification and screenshots

The player baseline passed 1,737 frontend tests, lint/TypeScript, production/review builds and all six preview guards. Its 24 hosted browser groups covered real native playback, expiry/state preservation, media failures, extensionless MP4/WebM, authentication/permission boundaries and mobile controls using synthetic/intercepted services. The final expanded flow passes **1,823 frontend tests**, lint/TypeScript, both builds and all six guards, plus **37 compiled browser groups**:13overview/report,13player,9authenticatedadapter,2mobile. Checks include normal instructor login, missing-work counts, all filters/search/exams, offline recovery, report failures/timeouts/expiry, verified PDF download and mobile cards. Latest-head hosted verification is recorded in the PR.

See the [screenshots and presentation guide](../previews/submission-video/README.md). No real accounts, student media or backend writes appear in the evidence. Implementation follows the official [Video.js React lifecycle guidance](https://legacy.videojs.org/guides/react/), [options](https://legacy.videojs.org/guides/options/) and [Player API](https://docs.videojs.com/player).

## TA drift — task 20.6

Under the exam heading, after **Final grades**, the **TA grading drift** panel (`components/TaDriftPanel.tsx`, `lib/taDrift.ts`) reads `GET /TaDrift` ([contract](../api/ta-drift-contract.md)). Instructors see every TA: alerts first, then each TA's averages per criterion (open when that TA has an alert). A TA sees **Your grading compared with the instructors**, only their own averages. **Refresh** reads again; an alert clears once the gap is back within 10% of the criterion's points. The demo backend shows exam "Graded oral exam" with one TA alert and one TA without enough scores.
