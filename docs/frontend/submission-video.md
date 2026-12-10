# Instructor submissions and video playback — task 11.4

Instructors review their exams under **Submissions** and assigned TAs use **Grading**. Both pages read the roster, submission status, video and report through the authenticated API. Each submitted response opens in the [grading workspace](grading-workspace.md).

## Instructor navigation

1. Sign in as an instructor and choose **Submissions** in the left sidebar (`/instructor/submissions`). Open the [instructor demo](https://viva-dev.pages.dev/demo/instructor) to try it on the shared development site.
2. Select an exam. Its roster shows students who submitted and those still expected to submit.
3. Review counts, search by name/email, and filter **All students**, **Submitted**, **Not submitted**, or **Needs attention**. Uploaded, transcribing, ready for review, graded, approved and processing-failed records all count as submitted: a later processing failure does not mean a student failed to submit. Under **By status** (task 11.3), filter by one exact status; each option shows its count. A processing failure shows its `error_message` under the status. The exam, filter and search are kept in the URL (`?exam=501&status=error&q=amber`), so they survive **Grade submission** → **Back**, a reload or a shared link.
4. Press a student’s **Grade submission** button to open `/instructor/submissions/:submissionId`. Each detail displays the student, exam, submission state/upload time, video and optional PDF report. Approved work opens read-only through **View approved work**. A student without work has **Awaiting submission** instead of an action that invents a submission.
5. Play the video, select a speed, seek, adjust volume or open fullscreen. **Open PDF report**, **Download PDF report**, and **Refresh report link** work for attached reports; missing reports have an explicit state.
6. **Back to student submissions** returns to the correct exam. If a copied URL contains the wrong exam query, the detail response reconciles the link to its actual exam. Existing Builder/roster drafts and operation locks remain intact across instructor sidebar navigation.

**Refresh exams** and **Refresh submissions** reload the authorized exam and roster data. Failed reads show **Retry**. Invalid IDs, unavailable videos and missing reports have their own messages.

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

The isolated preview uses the instructor page with synthetic exams, roster records, videos and PDF samples. **Algorithms oral exam** includes submitted and missing work. **Practice oral exam** shows a roster with no submissions. **Empty roster exam** has no students. This was the review environment for the original overview, merged November 3, 2026. [PR #45](https://github.com/Ulrixon/VIVA/pull/45)

Locally, run `npm ci` and `npm run dev` in `frontend/`, then open **http://localhost:5173/previews/submission-video/#overview**. To review the compiled artifact:

```bash
VIVA_SUBMISSION_VIDEO_PREVIEW=true npm run build
node scripts/check-submission-video-preview-build.mjs preview
npm run preview
```

Open **http://localhost:4173/previews/submission-video/#overview**. The compiled preview requires the submission-video build flag. The instructor and TA routes on the ordinary site use their signed-in services.

## Video controls and signed-link recovery

The reusable Video.js player provides play/pause, seeking, volume, fullscreen and **0.5, 0.75, 1, 1.25, 1.5 and 2×** speeds. Seek and volume controls remain available at narrow widths instead of being hidden by library defaults. A ref exposes `getCurrentTime()`, `seekTo(seconds)` and `refreshViewingLink()` for transcript seeking and criterion evidence navigation in the grading workspace.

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

## Authenticated API integration

Both instructor and TA lists use `createSubmissionReviewApi` to page through `GET /ClassSubmissions` for the selected exam. `GET /IndividualSubmission?submission_id=…` returns the authorized work details and signed media links. Calling it again renews the links. A TA’s course and exam assignments determine which submissions they can open. The grader-only workspace performs its own staff check before exposing scores, suggestions or rubric information. [Submission read contract](../api/submissions-contract.md) · [Workspace read contract](../api/submission-workspace-contract.md)

## Verification and screenshots

The original task 11.4 player baseline passed 1,737 frontend tests, lint/TypeScript, production/review builds and all six preview guards. Its 24 hosted browser groups covered real native playback, expiry/state preservation, media failures, extensionless MP4/WebM, authentication/permission boundaries and mobile controls using synthetic/intercepted services. The expanded preview passed **1,823 frontend tests**, lint/TypeScript, both builds and all six guards, plus **37 compiled browser groups** (13 overview/report, 13 player, 9 authenticated adapter and 2 mobile). Checks include normal instructor login, missing-work counts, all filters/search/exams, offline recovery, report failures/timeouts/expiry, verified PDF download and mobile cards. The original hosted results are recorded in PR #45.

See the [screenshots and presentation guide](../previews/submission-video/README.md). No real accounts, student media or backend writes appear in the evidence. Implementation follows the official [Video.js React lifecycle guidance](https://legacy.videojs.org/guides/react/), [options](https://legacy.videojs.org/guides/options/) and [Player API](https://docs.videojs.com/player).

## TA drift — task 20.6

Under the exam heading, after **Final grades**, the **TA grading drift** panel (`components/TaDriftPanel.tsx`, `lib/taDrift.ts`) reads `GET /TaDrift` ([contract](../api/ta-drift-contract.md)). Instructors see every TA: alerts first, then each TA's averages per criterion (open when that TA has an alert). A TA sees **Your grading compared with the instructors**, only their own averages. **Refresh** reads again; an alert clears once the gap is back within 10% of the criterion's points. The demo backend shows exam "Graded oral exam" with one TA alert and one TA without enough scores.
