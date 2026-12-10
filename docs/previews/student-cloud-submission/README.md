# Student final-file previews and cloud-adapter browser evidence

For the current assigned-exam workflow, open the [student demo](https://viva-dev.pages.dev/demo/student) or follow the [student guide](../../user-guide.md#students). The screenshots below came from a fixture run. The two cloud reports at the end document separate tests.

Captured November 11, 2026 from the local **compiled production application** on the actual authenticated student exam route. Accounts, exam content and Auth/API/R2 responses are synthetic intercepted fixtures. Video/PDF rendering, MediaRecorder, IndexedDB and XMLHttpRequest are real browser APIs. No hosted student account, recording or database row was changed by these checks.

| Screenshot | What it shows |
| --- | --- |
| [Final review](final-review.png) | The exact selected video and PDF before submission, with native controls and open/download fallbacks. |
| [Ready to submit](ready-to-submit.png) | Both files have passed the verification step; explicit review enables Submit answers. |
| [Confirmed submission and saved files](submitted.png) | The backend-confirmed UI, saved video player and rendered saved PDF together. Captured at 1366 × 2300 so both media surfaces are painted. |
| [Phone review](final-review-mobile.png) | The final-file preview and confirmation controls at 375 px. The existing upload sidebar is retained on desktop. |
| [Interrupted report upload](upload-retry.png) | The failed report can be retried while the selected files and successfully verified video remain. |
| [Confirmation retry](confirmation-retry.png) | Upload completion alone does not show Submitted; a failed final confirmation keeps the reviewed files available. |

All **15 strict browser groups passed in that run**, with zero page errors and zero unexpected application requests. The [sanitized verification summary](verification.json) lists the exact checks and limits. The flow verifies authenticated student-safe content, selected-file byte identity, PDF/video open and download, URL replacement/revocation, real adapter XHR staging and verification, explicit final confirmation, report-only retry, confirmation-only retry, server-state readback after refresh, My Exams → Review submission navigation, draft restore, camera-take preservation when opening a PDF or hiding the tab, 375/320 px layouts, access denial and separate practice behavior.

Native XHR file bytes, credential isolation and progress-handler attachment are verified. Because Playwright intercepts the transfer, this run does **not** measure live network upload-progress events; focused adapter unit tests cover those event semantics. Browser-internal Chromium PDF-viewer resources are allowed, while unexpected external application requests fail the run.

The fixture server records a submission only after `/SubmitExam`; `/VerifyUpload` does not create one. This establishes frontend integration with the implemented contract, not hosted database/R2 acceptance. Any separate live backend checks and deployment status belong in the PR's rollout report.

Temporary Playwright harnesses are outside the application. Production receives no fixture provider, synthetic credentials, debug controls or mock fallback for normal assigned exams.

## Separate real development-cloud acceptance

The [live verification summary](cloud-verification.json) records nine successful authenticated checks against the deployed Worker, real private R2 storage and hosted Postgres. A small isolated synthetic student/exam submitted a video/PDF pair; saved readback matched both source hashes. Missing PDF rejection created no row, retries returned one canonical receipt, legacy completion preserved the pair, and overwriting staging objects did not alter submitted files. Pages-origin API/upload/view CORS and video range requests passed.

All test R2 objects and SQL/Auth fixtures were removed and absence verified. The transcription poller created automatic audit references during the run, so cleanup required a short locked maintenance transaction removing only the synthetic transcription audit rows; the append-only guard was restored and verified enabled. Real audit history was untouched. This does not add an application audit-deletion capability.

The [required backend pre-PR report](backend-pre-pr-check.md) has no failing checks, with the measured Python snapshot startup warning preserved. No new paid resource or main merge was performed. These live API checks supplement the separately labeled synthetic browser screenshots; they do not turn the screenshots into real-user evidence.

## Local UI with real cloud services

The [local-browser verification](local-cloud-verification.json) records a real `localhost:5173` frontend using actual Supabase login, Worker APIs, private R2 and hosted Postgres, without intercepted Auth/API/storage responses. Selected MP4/PDF submission survived reload; camera-recorded WebM/PDF submission reopened through My Exams. Saved bytes matched the originals, real XHR progress events fired, and the final camera run had no browser or failed cloud-request errors. Synthetic camera/microphone devices and small isolated files were used. All test data was removed; no application code change was required.
