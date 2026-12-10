# Progress

## Project status at 2026-12-10

| Area | Latest repository milestone | Evidence |
| --- | --- | --- |
| Student portal and grading | Published exams, verified cloud submission, grading, approval, student feedback, and Canvas CSV export have normal application routes. | [User guide](../docs/user-guide.md) · [Submission](../docs/frontend/student-cloud-submission.md) · [Grade export](../docs/api/grade-export-contract.md) |
| Instructor dashboard | PR #108 merged the statistics API. The shared dev instructor dashboard displayed aggregate scores and a distribution on December 10. | [Statistics contract](../docs/api/exam-statistics-contract.md) |
| Development demo | PR #117 added direct student, TA and instructor sign-in links for dedicated demo accounts. | [Expo sign-in note](tasks/expo-demo-login.md) |
| Student feedback | PR #118 added a standalone migration for existing databases. The feedback contract records application to dev on December 3. | [Migration](../database/migrations/2026-12-03-student-feedback.sql) · [Feedback contract](../docs/api/feedback-contract.md) |
| Draft feedback | PR #119 merged the grader-triggered summary job, ARC worker support, schema section 37 and UI. | [Draft-summary contract](../docs/api/draft-summary-contract.md) |

The [December handoff](tasks/2026-12-10-project-handoff.md) records the latest checks and remaining release questions. Independent task and PR histories are under [tasks](tasks/). Earlier test counts below belong to their named revisions.

<details>
<summary>Earlier branch, deployment and local-session records through December 2, 2026</summary>

Current task progress and verification are recorded in separate [task notes](tasks/) to avoid concurrent PRs rewriting this shared summary. Find relevant notes with `rg --files memory-bank/tasks`; recheck every dated claim below.

The [grader speaker correction verification](tasks/grader-speaker-corrections.md#verification-and-release) covers both grader routes and the database rollout dependency.

For recording, upload, media assembly and grading readback, see the [cross-service verification and rollout notes](tasks/assigned-exam-question-videos.md#verification-and-release).

## Update 2026-11-11 — Student exam questions done locally

- Tests: database 198, backend 1143, frontend 2066; tsc, oxlint, build pass. Local route check: student 200 without sample answers, instructor 403.

## Update 2026-11-11 — Report attachment (C2) done locally

- Tests: database 193 pass (8 new), backend 1112 pass. Not committed; not on hosted.
- Real student uploader wired on the recording page: frontend 2052 tests, tsc, oxlint, build pass; local API + R2 end-to-end check passed.

## 2026-11-15 — Local setup verified on macOS arm64

- Prepared checked-out main `effe72b` for local UI development using the existing shared services, as explicitly selected by the user. Repo-local Node 24.22.3 / uv 0.12.21 / Python 3.13.15 and locked dependencies are installed in ignored locations. Public frontend configuration is present; private backend configuration remains absent. Added the root-invoked `scripts/local-dev.sh` launcher and README instructions.
- Fresh checks: **2,081 frontend + 1,150 backend + 185 SQL + 20 seed-validation + 28 transcriber = 3,464 tests passed**, frontend lint/TypeScript/production build and launcher shell syntax passed. No dependency or lockfile changes. Existing chunk-size and TestClient deprecation warnings do not fail checks.
- Native Chrome smoke: login form and login-free synthetic Exam Builder render without page exceptions; from localhost:5173, hosted API health returns 200/ok (`3fba84e`) and public Supabase Auth settings returns 200. No account credentials were used. Authenticated workflows, hosted SQL installation, uploads and transcription end-to-end were not checked.
- Follow-up: Vite stopped at the user's request; port 5173 has no listener. Restart with `./scripts/local-dev.sh`; the local setup remains installed. No local Supabase/WhisperX model installation is needed for the chosen mode. No hosted data writes, cloud changes, commits or pushes were performed.


## 2026-11-09 — PR #59 latest-main integration checkpoint

- Incorporated fetched main `2e6249c`/PR #60 normally into task 11.5 and resolved frontend/memory conflicts. Retained main’s `GET /Transcript`, `POST /SwapSpeakers`, native timestamp seek and mapped transcript UI. Narrowed the unreleased workspace endpoint to grader-only rubric/context and removed duplicate transcript query/state/display logic.
- Verified integrated source: **2,068 frontend tests / 84 files; 1,150 backend tests**, lint/TypeScript, production and combined six-preview builds and all **12 inclusion/exclusion guards**. Backend workspace has 38 focused cases; main’s transcript/speaker regressions remain. Existing chunk-size/TestClient warnings remain non-failing.
- **23 fresh compiled-browser groups pass**, synthetic Auth/API/media only: real browser playback, one transcript panel, strict transcript API, saved speaker swap and reload, time seek, stable player/criterion state, desktop/mobile scroll/layout, terminal permissions and transient failures. Recaptured screenshots replace the pre-PR60 panel evidence; do not infer hosted deployment or real data success.
- Commit/push/latest-head GitHub CI/Pages/mergeability are pending at this documentation checkpoint. User authorizes updating PR #59, not merging it. Backend route deployment, installed main transcript SQL/runtime prerequisites and populated hosted instructor/TA acceptance remain separate. No provisioning, SQL/secret/real-data mutation is performed.

## 2026-11-09 — Task 11.5 PR publication

- Published implementation `3c20be8369d929482de43b3e21d395601bca88d3` in open/non-draft [PR #59](https://github.com/Ulrixon/VIVA/pull/59); MERGEABLE against verified main `4712d9b`, desktop/scrolled screenshots embedded, narrow/wide screenshots and guides linked. No review requests, merge or backend deployment.
- Backend/Frontend/Pages checks are running at the publication checkpoint. The memory-only follow-up needs its own latest-head read-back; existing local 2,042/1,130 tests and 19 browser groups are unchanged. Hosted endpoint/deployment and real data acceptance remain pending.

## 2026-11-09 — Task 11.5, local implementation from main `4712d9b`

- Done in source: existing instructor/assigned-TA details flow now includes rubric definitions on the left and existing Video.js/transcript on the right; independent scrolling, shared criterion/player context, loading/error/processing/empty states, unchanged viewing-link and report behavior. New real grader-only read endpoint fills the verified rubric/transcript read gap using existing SQL/table definitions. No scoring or provider logic added.
- Local verification on final source: **2,042 frontend tests / 83 files; 1,130 backend tests** (48 new workspace cases plus route-guard expansion); oxlint clean; production and combined six-preview builds pass; six production exclusions and six review inclusions pass. Existing Vite chunk-size and Starlette TestClient deprecation warnings remain non-failing.
- **19 compiled-browser check groups pass** with no page errors or unexpected requests: 1366×900/768 layout and readable first segments, independent/max scrolling, same player during paused/playing criterion changes, six speed/media controls/fullscreen, manual and five-second expiry refresh, transcript reload without media reload, focus, submission identity changes, instructor list/back, assigned-TA access, denied-before-media, 503 retry/404 navigation, processing/failure/empty states and access-revocation/sign-out cleanup. Synthetic sign-in/intercepted APIs and real native playback of synthetic byte-range MP4s; responsive checks at 768/375/320 px. Final captures/verification are in `docs/previews/grading-workspace/`; do not infer real hosted data or deployment from them.
- Pending release: commit/push/PR if requested, teammate review, backend/frontend deployment, actual hosted instructor/TA and populated transcript walkthrough. No schema migration required by this task; existing schema/runtime/transcription prerequisites still apply. No cloud/SQL/account/media writes or deployment were performed.

## Update 2026-11-08 — GET /Transcript done locally

- Section 24 and `GET /Transcript` for the 10.3 demo. Not committed, not on hosted. Remaining: hosted sections 19–24; worker and R2 secrets.
- Frontend transcript panel and swap button done locally (instructor review and grader pages). Not visually checked in a browser.

## Update 2026-11-08 — Task 9.7 part B (hosted) passes

| Check | Result |
| --- | --- |
| 60 synth students `/UploadUrl` at once | 60/60, 2.2 s |
| 3 × 500 MiB PUT to hosted R2 | 3/3, 21–22 s each |
| `/CompleteUpload` after PR #54 | 3/3 200 verified (submissions 1–3); replay returns the same submission |
| Refusals (422 missing, R2 403 length, 403 not_owner, 413/400/404/401) | All correct |

Task 9.7 is complete (parts A and B). Test data cleaned up. Then 60 real mock-exam clips (V01–V10 in turn) uploaded as synth01–60's submissions 4–63: 60/60 verified, 1.2 GB in 21 s.

## Update 2026-11-07 — `POST /SubmitScore` route

| Check | Result |
| --- | --- |
| Backend tests | 1,070 pass |
| Local end-to-end (local Supabase, real tokens, synthetic data) | 18/18 |
| `pywrangler dev` / hosted | Not run; hosted needs section 21 |

Pending: PR for `feat/submit-score-route`; apply section 21 on hosted; the grading UI that calls the route (main grader and "Take over").
## Update 2026-11-07 (later) — 10.1 signed off; `viva_transcript_save` 204 fix

- 10.1 trigger: polling, signed off 2026-11-07.
- `fix/transcript-save-returns`: database 182 and backend 1012 tests pass (new: boolean return, replay `false`, 204 not success). Not committed, not on hosted.

## Update 2026-11-06 (late) — Task 9.7 part B (hosted) and `/CompleteUpload` fix

| Check | Result |
| --- | --- |
| 60 synth students `/UploadUrl` at once (hosted) | 60/60, 2.6 s wall |
| 413 / 400 / 404 / 401 refusals | Correct |
| 3 × 500 MiB PUT to hosted R2 | 3/3 HTTP 200, 17–50 s |
| Wrong length vs signed length | R2 403 |
| `/CompleteUpload` (hosted) | **500 every time**: httpx HEAD bug on Workers |
| Fix (ranged GET) on `fix/complete-upload-r2-head` | 1011 backend tests; local Workers probe confirms |

Pending: review/merge/deploy of PR #54, then rerun the three uploads and completions; delete the test objects; tell Anil about the 204 `viva_transcript_save` risk.

## Update 2026-11-06 (night) — Merged main's upload completion; schema renumbered

- Main (PR #37) added section 19 `viva_upload_complete` (task 9.4). Anil's sections moved up one: 20 grade export, 21 score save, 22 transcription jobs (+ `transcripts.claimed_at`), 23 speaker swap. Older entries below use the old numbers (19–22). Code, tests and contract docs now use the new numbers.
- None of sections 19–23 are on hosted yet. Kept the `NOTIFY pgrst` after section 17 that main's merge dropped, so section 17 can still be applied on its own.

## Update 2026-11-06 (evening) — 10.4 and 10.5 done locally

- Sections 21–22, worker failure reporting and `POST /SwapSpeakers`, with a local end-to-end check. Not committed, not on hosted.
- Remaining for the demos: apply sections 19–22 on hosted; set the worker secret and R2 secrets; a segments read route and the swap button; a real recording through the CS Launch worker.

## Update 2026-11-06 (later) — Main-grader rule and score save RPC

- Done locally: schema section 20 `viva_score_submit` (main-grader claim and take-over) and the section 19 export using the main grader. 155 database and 894 backend tests pass. Not committed, not on hosted.
- Pending: the `/SubmitScore` route (Rahil), a take-over control in the grading UI, and the transcription RPCs PR #49 needs.

## Update 2026-11-06 — Tasks 11.2, 15.1, 15.2 (Anil Kommineni, `submissions-api`)

- Done, committed: 11.2 `GET /ClassSubmissions` (roster-first, counts, cursor) and `GET /IndividualSubmission` (15-minute R2 view links), with the frontend review page on the real API. Merged with main `8347b9c`; schema sections 17–18 are on hosted (whole-file rerun on 2026-11-06).
- Done locally, not committed: 15.1 Canvas layout and samples; 15.2 `GET /ExportGrades` and section 19. Tests: 826 backend, 137 database. Local end-to-end export run passed with synthetic data.
- Pending: section 19 on hosted; R2 Worker secrets; full end-to-end submissions check; Canvas checks against a real VT export; 10.4 and 10.5 (blocked on 10.1–10.3).

## Update 2026-11-07 — Speaker model baked into the transcriber image

- `services/transcriber` `uv run --group dev pytest -q`: 28 passed (2 new `diarize_model` tests).
- In the live pod, pyannote loaded from a local folder offline with no token. A small test image built the same way contained the model and no trace of the token (`docker history`, `docker save`); without the secret and cache the step was skipped.
- Not yet verified: the full Actions build of this branch and a `--file` run on the pushed image.

## Update 2026-11-06 — Worker deployed to CS Launch

- `services/transcriber` `uv run --group dev pytest -q`: 25 passed after the CPU-torch relock (no `nvidia-*` packages in `uv.lock`).
- Workflow `Transcriber image` run 42169605028 succeeded for `a659911`; image is amd64 with telemetry off.
- On Discovery: PVC bound (20 Gi, ceph-rbd); image pulled in 80 s; all models loaded; ~3.9 GiB idle; no restarts; `/next` returns 404 as expected (routes not deployed). Node `rb15-re-29-2` failed to mount Ceph (`rbd.csi.ceph.com not found`); the pod ran after rescheduling.
- Not done: R2 egress, peak memory and timing on a real recording, the API secret, the RPCs, #35 wiring, CI read-back for the other PR #49 checks.

## Update 2026-11-05 — PR #49 polling worker

- Local checks on head `a5254f6`:
  - backend `uv run pytest -q`: 672 passed;
  - `services/transcriber` `uv run --group dev pytest -q`: 25 passed (WhisperX stubbed);
  - `kubectl kustomize deploy/k8s/whisper-worker` renders only a Deployment and a PVC.
- Docker: the `linux/amd64` image builds (12.8 GB) and runs as uid 1000. With no env it exits 1 (`VIVA_API_URL is not set`). No real recording has gone through the worker.
- A fresh whole-branch review found 1 Critical issue: httpx INFO logs exposed signed URLs. It also found 2 Important issues: a systemic failure could burn every queued recording's attempts, and a single failed result post discarded the transcript. All three were fixed test-first.
- Deferred minors:
  - a crash outside a job restarts the pod;
  - `TORCH_HOME` is not on the PVC;
  - the download timeout is per read, and there is no liveness probe;
  - after #35, a signing error after a claim costs an attempt.
- Not done: CS Launch apply, the RPCs (schema owner), the #35 signer wiring, the backend pre-PR check (deploy not authorized), and CI read-back.

## Update 2026-11-04 — Task 14.2 parser (frontend, local)

- Done locally: rule-based grading command parser, AI-fallback interface, and preview demo. See `docs/frontend/speech-capture.md` "Task 14.2".
- Pending: a backend interpreter endpoint (VT ARC, once the backend can reach it, for example on CS Launch); the real grader screen; a comment proposal in the 14.3 panel.

## Update 2026-11-04 — PR #49 transcription groundwork

- Local checks on head `807df8b`: backend `uv run pytest -q` 636 passed (29 new); `services/transcriber` `uv run --group dev pytest -q` 14 passed, with WhisperX stubbed.
- Docker: the `linux/amd64` image builds (12.8 GB; amd64 because torchcodec has no linux/aarch64 wheel). In a container: `/health` 200, missing token 401, HTTP URL 422, `import whisperx` OK. No real recording has been transcribed through the container.
- A whole-branch review by a fresh reviewer found no Critical issues. Fixed test-first: a failed model load no longer leaves the service broken; requests are refused (503) before downloading when busy. SubmitScore check order corrected (schema 422 → 404 → 403 → 409 → semantic 422).
- Deferred minor findings: token checked after body validation; URL check is https-only; no upper bound on segment times; `isinstance` guard on RPC error codes; an untimed first word is dropped (inherited from `eval/speaker_labels`); `time_spent_ms` maximum; transcriber tests not in CI; 10.4 should treat PT409 after a timed-out save as success.
- Not done: the backend pre-PR check (needs a deploy to the shared Worker, not authorized); CS Launch deployment; CI read-back.

## Update 2026-11-03 — Self-hosted models decision recorded

- Task 10.6 (PR #43) is merged into main (`0fed347`).
- Decision recorded: self-hosted WhisperX replaces AssemblyAI, with CS Launch deployment planned (not started). The grading provider is reopened (Workers AI is third-party). See `decisions-and-open-questions.md` 2026-11-03.

## Update 2026-11-03 — Task 11.3 first part (frontend, mock data)

- Done locally on `feat/task-11-3-status-filters`: exact-status filters with counts, error message display, filter/search in the URL. Built on merged PR #45.
- Pending: connect the real `GET /ClassSubmissions` and `GET /StudentList` once task 11.2 exists, then demo on the hosted demo class.

Publication follow-up2026-11-02: original player PR44 was merged during the new instructor-overview work as main `332ae4e` (liveGitHub merge verified). Created `feat/task-11-4-instructor-review` from the completed follow-up work and merged main332ae4e normally with no conflicts. New [PR #45](https://github.com/Ulrixon/VIVA/pull/45) contains only the user-requested instructor overview/work/PDF/mock additions relative to currentmain; PR44 is historical/merged, not reopened or amended. Seven new screenshots and guide links updated toPR45. Main332ae4estillhas noIndividualSubmission/ClassSubmissionsimplementation; actualbackendacceptance remainspending.

Current source remains **1,823frontendtests +37compiledbrowsergroups**, lint/TS/builds/12guards passed. Preview target `https://pr-45.viva-dev.pages.dev/previews/submission-video/#overview`, actualinstructor route `/instructor/submissions` with explicitmockbackend. FinalPR45head CI/deployment/37hostedgroups require independentreadback. Memoryconflictresolution retains allprior histories; no credentials/studentdata/cloudstate are stored here. No newPR merge or realdatawrite is authorized/performed.

## Update 2026-11-02 — Instructor roster and submitted-work review, backend mocked

User extends task11.4/PR44: instructors must see every rostered student's status, select submitted work, and identify missing submissions; backend explicitly mocked for now. Implemented `/instructor/submissions` exam selector, complete roster, counts, search/status filters, loading/error/retry/empty states, and selected video/PDF detail with Back to actual exam. Missing work has no fabricated submission/action. Failed roster/submission reads never infer that everyone is unsubmitted. Submitted processing-error records still count as submitted. Mobile cards keep Review buttons visible.

Default instructor provider is intentionally synthetic/read-only, rather than fallback after a real API error. Shared `/grader/submissions` still exercises the authenticated real adapter; actualbackend endpoints remain absent/pending. Mock work is independent of student9.6 local receipts and is not real class data. Video/PDF viewing, download, expired-link refresh and cleanup are functional; PDF download is bounded/validated/cancellable, with busy leases released even if a request ignores abort. Context and access-denial guards prevent stale student's report/video from surviving a switch.

New user direction means ordinary authenticated builds now include shared synthetic sample media for this instructor mock flow. Only the standalone overview/recovery stress entry and fault controls remain PR-only; artifact guard updated deliberately. No-login demo is `/previews/submission-video/#overview`, normal login → Instructor → Submissions. No backend/data/schema/secret or infrastructure operation performed.

Main advanced again to `954e13f` (PR42 exam error handling), incorporated normally as9f01784 without conflicts; prior three-memory conflict resolution and both upstream histories are retained. Current verified local totals: **1,823 frontend tests/75files**, lint0warnings/TypeScript, production/all-six review builds and12artifactguards, **37 compiled browser groups** (13 overview/report,13player,9real-adapter,2mobile). Native video/seek/speed/fullscreen, PDF navigation/download/independent validity, roster states/offline/retry/timeouts/expiry, Back/actor/context and mobile cards pass with synthetic/intercepted services and no pageerrors/unexpectedrequests. Seven new inspected screenshots supplement the existing five. This expanded head still needs GitHub CI/Pages/hosted readback; previous fbe861d's24hostedgroups remain attributed earlier evidence. No main merge/forcepush.

## Update 2026-11-02 — PR #44 memory conflicts resolved with current main

Fetched main `ca0f831`, which merges PR #43 (speaker-label evaluation) and PR #34 (Workers AI client), after task 11.4 started from `613fcaa`. The conflict was limited to `active-context.md`, `progress.md`, and `decisions-and-open-questions.md`; both sides are preserved below. Player, recorder, evaluation and Workers AI source changes have no merge conflicts. The earlier apparent GitHub/base discrepancy is explained by main advancing during verification; old base/CI snapshots remain dated history.

Current task 11.4 source includes Video.js controls and six rates, state-preserving refresh, authenticated instructor/TA readers, extensionless MP4/WebM support, mobile seek/volume controls, and a PR-only synthetic demo. Final pre-merge checks: **1,737 frontend tests**, lint/TypeScript/builds and **24 local browser groups** (13 playback + 9 authenticated-route + 2 mobile). A hosted Pages range issue was fixed only in synthetic fixture delivery; real HTTPS/R2 playback is unchanged. New merge-head CI, Pages and hosted checks must pass before claiming this PR is verified. `/IndividualSubmission` still has no backend implementation on incoming main, so actual hosted instructor/TA signing and access acceptance remain pending.

Incoming 9.7 and 10.6 evidence below is attributed upstream history. No real media, student records, credentials, evaluation run, SQL change, backend deployment or cloud-resource mutation is performed to resolve these conflicts. Normal merge preserves both histories; PR #44 remains subject to teammate review and is not merged into main. This bank is AI-session continuity only, not live service authority.

Final compatibility2026-11-02: source-selection helper supports extensionless signedURLswithnoMIME percontract, preferringexplicitMIME/path extension/nativecanPlayType hint. ActualVideo.jsHtml5handlerpassesonlysrc tovideo; no URLrewrite/HEAD/extratransfer. Finalfullsuite **1,737tests/69files**,43targetedplayer/source, lint/TS pass. Compiledauth9groups prove extensionlessHTTPSMP4+WebM nativeplay/seek/1.5x aswellaspermissions/retry/TA; combinedcurrentlocalbrowser24groups13+9+2. GitHubunexpectedlyreportsremotehead e57a362CONFLICTINGwhilebase613fcaa isancestorandlocalmerge-treeexactlyequalsHEAD; resetcomparison/newheadstatusmustbeverified, no fakeconflictresolution or forcepush.

Fixture-delivery fix verified locally2026-11-02: rebuiltcompiledpreview passes13native+2mobilegroups usingBlobfixtures; authharness expandedto8groups and passeshostedagainstunchangedrealplayer/adapter, including genuineHTTP403signed-media reauthorization/looplimit. Finalexpected23browsergroups (13+8+2); exactnewheadhostedreadback remainsrequired. Normalproductiondoesnotincludefixtureloader. No newrealcloudservice/datawrite.

Hosted follow-up2026-11-02: PR44head22e1626 passed Backend41544188950/Frontend41544188965/Pages41544188936, exactGitHubdeploymentsha confirmed. Hostedauth7groupspassed, but syntheticpreviewHTTPmedia onPagesreturned200forRange and Chromiumseekable0evenfullybuffered; seekgroupscorrectlyfailed. Fix onlyPRdemo fixture delivery: cache fetchedsmallsyntheticBlobs, freshownedobjectURLpermockgrant, revokeonpreviewunmount; realHTTPS/R2adapter unchanged. Add invalidsyntheticmedia scenario to exercise native error/retry without pretendingBlobURLsareHTTP403. Re-run hostedacceptance onnewhead beforeclaimingpass.

Publication checkpoint2026-11-02: implementation `f45c075` pushed as open/non-draft [PR #44](https://github.com/Ulrixon/VIVA/pull/44) to main. Screenshot/guide links and explicit backend gate are in the PR. Pages target `https://pr-44.viva-dev.pages.dev/previews/submission-video/`; latest-head CI/deployment/mergeability must be read back before claiming hosted success. Review/approval and real backend acceptance remain separate; no main merge.

## Update 2026-11-02 — Task 11.4 player and authenticated readers

New branch `feat/task-11-4-submission-video-player` from freshly updated main `613fcaa` (recorderPR39 now merged). Implemented Video.js8 player standardcontrols/sixspeeds, signed-link renewal preserving position/rate/play-pause, bounded recovery/error states, full lifecycle disposal/staleevent protection and currenttime/seek refs. Authenticated GET IndividualSubmission adapter follows proposedcontract, instructor Submissions sidebar/openID route and shared signed-in courseTA reader; no mock fallback on real routes. Player loads on demand. PR-only synthetic native-video recovery demo and sixth inclusion/exclusion guard added; human guide/READMEs explain navigation and backend dependency.

Verified final frontend **1,731 tests**, clean lint/TS/productionbuild; native browser/demo and finalcompiled/publication evidence recorded next. No backend/schema/secret/resource/data writes; unchanged backend/SQL not rerun locally. Main does not implement IndividualSubmission and no matching openAPI PR was found. Actual instructor/TA authorization/R2 signedGET acceptance stays pending Anil endpoint/GETCORS, while11.3 class-list and Sprint4workspace remain outside scope. Earlier9.5/PR39 draft entries are historical, superseded by main613fcaa.

Final local verification2026-11-02: normalproduction/all-sixreview builds and12artifactguards pass; compiled **13nativeplayback+7authenticatedroute groups** pass with synthetic media/accounts/interceptedAPI and no pageerrors/unexpectedrequests. Includesactual5secondexpiry, native media403 reauthorization boundedonce, allspeeds, playbackstate, disposal, actor/TA permission and token boundaries. Browser found duplicate React siblingkeys; unique form/player prefixes fix repeatedIDnavigation, verified oneform/oneplayer through valid/403/404/missing/network states. Five inspected synthetic screenshots committed under `docs/previews/submission-video/`; no realAuth/R2/data claim. Mainre-fetched unchanged613fcaa.

Mobile follow-up: two final compiled375/320groups pass actualpointer/keyboardseek+volume, play/mute/fullscreen and speedchoices with nooverflow/errors. ResponsiveCSS retains those controls despite Video.js default hiding; updated phone screenshots inspected. Final totals20functionalbrowsergroups+2targetedmobilegroups, no realservicewrite.

## Update 2026-11-02 — Task 10.6 speaker-label accuracy

| Item | Status | Evidence |
| --- | --- | --- |
| WhisperX transcription + diarization, 10 logs | Done locally | `work/*/utterances.json` (Git-ignored) |
| ARC role labels, 10 logs × 3 runs | Done | `work/*/roles-gpt-oss-120b-run*.json` |
| Accuracy report | Done: 99.1% end to end at ±1 s, 138/139 turns | `eval/speaker_labels/RESULTS.md` |
| Commit / PR | Committed `137aaec`; PR #43 open | Branch `feat/speaker-label-eval` |

## Update 2026-11-02 — Task 9.7 large-file upload test

| Item | Status | Evidence |
| --- | --- | --- |
| A: 60-roster eligibility (PGlite, #36 schema) | 6/6 pass | Scratchpad test, local |
| A: 60 students × 500 MiB through #36 `/UploadUrl` + #39 adapter to fake R2 | 60/60 verified, hashes match, Chromium ≤ 537 MiB | Local Playwright run |
| A: boundaries (500 MiB + 1, not rostered, size-mismatched link, cancel/retry) | Behave as contract expects | Same run |
| A: 60 simultaneous `/UploadUrl` | 60 distinct links in 106 ms | Local burst |
| B: hosted R2 500 MB upload | Blocked | #35–#37 unmerged, C1, R2 CORS/token, SQL 17 |

## Update 2026-10-28 —9.5/9.6 expanded student flow on PR39 branch

Main6483392 incorporated normally (e245327); merged sidebar/account/menu preserved with compact student labels. Implemented whole-exam/per-question take ownership, camera/mic/speaker source controls, opt-in live speech/typed fallback, actual local IndexedDB Save/Load/Delete drafts with media/transcripts/report/external selection, and9.6 Uploadfiles → per-fileprogress/verification → review → Submitanswers. Mockservice default; metadata-only demo confirmation persists after refresh, failed report/verification/finalization preserves successes, expiry/cancel/retry/duplicate/context guards implemented. Real adapter uses reviewed POST/UploadUrl+POST/CompleteUpload and signedR2PUT without appBearer but is not wired to live services; requires approved finalizer and rejects unsupported real per-question/practice flow.

Verified **1,622 frontend tests**, lint/TS, normal production/all-five review artifact guards, final compiled15 browser groups including same-tick capture/upload/load/navigation lock recovery. Native capture/encoding/playback and IndexedDB are genuine with synthetic camera/audio/accounts; speech/provider/speaker boundary mocked.1280/375/320 nooverflow; no errors/unexpected service requests. Actual Files and transcript/report/source choice restore byte-exactly, quota errors retain prior/current data,3verifiedvideos survive offline report retry without video rereads, finalization/storagefailures never showSubmitted, receipt survivesreload and clears independently ofdraft. Six final synthetic screenshots+guide committed path `docs/previews/exam-recording/`; human root/frontend/recording instructions updated. No backend/SQL/resource/key/real-user write.

Task9.6 hosted acceptance is still pending backend URL/completion deployment/pendingstate, agreed finalizer, R2CORS and per-question schema/API. Currentbackend contractonevideo+optionalreport; demo requiresPDF. Physical hardware/browser speech accuracy remain manual. No main merge. Earlier noSubmit/whole-exam-only snapshots retain theirdates and are superseded for this branch.

Published implementation96fd91e to existingdraftPR39, updated9.5/9.6title/body/navigation+sixembeddedPNG screenshots. Backend40776434866, Frontend40776434730 andPages40776434922 allSUCCESS; exacthead96fd91e confirmed, GitHubMERGEABLE against6483392. Hosted same15browsergroups pass with1280/375/320, genuine nativecapture/IndexedDB/syntheticmedia andinterceptedAuth/API/speech; zeroerrors/unexpectedcalls, norealhostedwrite. Finaldocs-onlyhead mustbecheckedindependently; PRstaysdraft/reviewrequired.

## Update 2026-10-27 — Sidebar/account fix on separate current-main branch

Implemented on `fix/persistent-instructor-sidebar`, based on fetched main `ced14ab`: always-left/sticky instructor sidebar, compact mobile Exams/Students labels, single accessible Primary navigation, top-right account email/role and dropdown-only Sign out. Native disclosure supports keyboard/Escape/outside dismissal; pending request guard prevents duplicate logout calls. Existing role guards, settings/roster draft retention and pending-write navigation locks remain. Review Builder also has compact navigation. Recorder PR #39 is isolated and unchanged.

Local checks: **1,281 frontend tests**, lint/TS, production/all-five review build guards; compiled real-route12 grouped browser checks plus Builder preview at1280/375/320 pass. Actual-route widths include768/767/320, sticky2000px, normal synthetic Auth form submission, reload, draft/CSV retention, pending locks, role isolation and successful/error-response sign-out. Auth SDK clears the local session on logout400, so login appears even on that error; generic callback rejection/retry UI is not browser-verified. All browser responses were intercepted and contain synthetic data; no hosted application writes or credential changes. Backend/SQL unchanged; no new local run claimed.

Original main `ced14ab` and updated screenshots are committed with matched1280×1000 and375×1000 fixtures in `docs/previews/sidebar/`; the README there explains navigation and comparison. Implementation `8857a07` published in open/non-draft [PR #40](https://github.com/Ulrixon/VIVA/pull/40), images embedded in PR body. GitHub MERGEABLE against current main, review required. Live preview `https://pr-40.viva-dev.pages.dev/instructor`, separate roster `/instructor/students`, mock `/previews/exam-builder/`. No main merge. Earlier PR #25 pending notes below predate current main and are historical.

Publication head `c1ca2f4`: Backend `40568484232`, Frontend `40568484223`, Pages `40568484369` all SUCCESS, exact Pages head confirmed. Hosted actual-route12 synthetic groups and Builder1280/375/320 retention regression pass without page errors/unexpected Auth/API requests; all service responses intercepted. Six embedded PR screenshots and corresponding GitHub files verified. Final documentation-only head requires its own CI/mergeability read-back; no additional runtime/source change or hosted data verification.

## Update 2026-10-27 — Task 9.1 CORS applied

- 2026-10-27 — The `main.tf` upload CORS rule was set on `viva-dev-recordings` and `viva-dev-reports` with `wrangler r2 bucket cors set` (neither bucket had CORS before); Cheng-Shun Chuang, the Terraform state holder, agreed in team chat. `r2_presign_check.py` then passed 7/7 (upload, length_mismatch, preflight, preview_origin, foreign_origin, expired, cleanup). Terraform state does not record the rule yet. Worker secrets are still not set.

## Update 2026-10-27 — LLM provider: Workers AI

- 2026-10-27 — The team chose Workers AI over ARC (team discussion). PR #34's comparison doc and backend README record it; the ARC client in PR #11 is no longer needed for grading. Still open: who approves real transcripts going to the provider, and whether to pay for Workers Paid. Nothing calls the client yet.


## Update 2026-10-26 — Task9.5 browser recording

Publication: implementation `9dc6687` pushed to draft PR #39. Backend/Frontend/Pages CI green; MERGEABLE at publication. Hosted HTTPS native12 groups pass (15.749s VP9+non-silentOpus, real browser capture/encoding/analyser/playback with synthetic devices, placeholder/mobile checks) with Auth/API intercepted and zero unexpected requests/errors. Local5173 restarted, physical-device walkthrough/team review pending, no real media/data or main merge. Docs follow-up needs own CI read-back.

New `feat/task-9-5-exam-recorder` from pulled main `ced14ab` (merged #33/#25). Signed-in practice and eligible-exam recording routes, clear mock questions, native camera/audio capture, RMS meter, timer, Stop/Re-record/preview/download, original File metadata handoff and device/URL cleanup implemented. Real exam access retains authenticated eligibility; practice never masks errors. No9.6 upload/submission,11.4 player, backend/schema/dependency/infra changes or real student/media/credential preservation.

**1,391 frontend tests**, lint/TS, production/all-five artifact guards pass. Native-media12 groups prove real encoding/playback of15.68s VP9+non-silentOpus, replacement/oldURL revocation, races/permission/capability/resource cleanup. Additional routing6 groups prove auth/roles/eligibility/context/error/practice isolation and zero prompts on mount.1280/375/320 captures inspected, zero outbound requests/errors. Physical-device/manual and hosted persistence not claimed. Guide: `docs/frontend/exam-recording.md`. Publication/CI/local server status to record after verification.


## Update 2026-10-26 — PR #25 conflicts resolved

| Item | Status | Evidence |
| --- | --- | --- |
| Merge main `90e883a` into `feat/sample-rubrics-roster` | Done locally; push pending (user runs it) | Conflicts only in four memory-bank files |
| PR #25 review/merge | Pending | |

## Update 2026-10-25 — Task 9.4 POST /CompleteUpload (first slice)

2026-10-25 — Task 9.4: `feat/complete-upload` (stacked on `feat/upload-url`) adds `POST /CompleteUpload` (auth + `uploadId` validation, 503 `storage_unavailable` until C1) and a signed-HEAD R2 object check for contract §8 step 5 (not wired until C1). Waits on Anil for C1/C2. Not checked: a presigned HEAD against live R2.

## Update 2026-10-25 — Task 9.1 live R2 check

2026-10-25 — Task 9.1 live R2 check (`backend/scripts/r2_presign_check.py`, Object Read & Write account token `viva-dev-upload-presign` scoped to both buckets): 5 PASS (upload, length_mismatch, foreign_origin, expired, cleanup), 2 FAIL (preflight, preview_origin) because CORS is not applied yet. Signer and signed-length enforcement are confirmed live; CORS waits on the Terraform apply (Cheng-Shun Chuang). Worker secrets are still not set.

## Update 2026-10-25 — Task 9.3 POST /UploadUrl

2026-10-25 — Task 9.3: `feat/upload-url` (stacked on PR #35) adds `POST /UploadUrl` with schema section 17 `viva_upload_eligibility` (not applied to hosted). It returns 503 `storage_unavailable` until C1 pending-upload storage exists (asked of Anil). The signer runs under local Pyodide. Open: the error shape (§4 envelope vs `{"detail","code"}`). Next: C1 from Anil, then 9.4.

## Update 2026-10-25 — Task 9.1 R2 upload setup

Draft PR #35 (`feat/r2-upload-setup`, head `566a740`) declares browser-upload CORS for both R2 buckets in Terraform, binds `viva-dev-recordings` as `RECORDINGS_BUCKET`, and adds a stdlib SigV4 presigner (7 unit tests, AWS reference vector) plus a live R2 check script. Local evidence: 588 backend tests pass, `terraform validate` passes (Docker linux/amd64), and `pywrangler dev` lists the binding. A fresh review found 2 Important issues: non-UTC signing time is fixed with tests, and the live script now covers the preview origin and expired-link CORS. Remote CI was unverified at PR creation. Not yet done: Terraform apply, R2 token, live check run, Worker secrets, backend pre-PR check. Contract V1 is still open until the live check passes; the Pyodide call is left to 9.3.

## Update 2026-10-25 — Workers AI client

Added `backend/src/llm/workers_ai.py` and the `AI` binding on `feat/workers-ai-client`, with a provider comparison against ARC. 593 backend tests pass locally. A local live check on 2026-10-25 returned schema-valid JSON 3/3. Not done: deployed check, Neurons from the dashboard, the provider decision.


## Update 2026-10-24 — New/Edit settings and sidebar student upload

For subsequent verification of the instructor update flow across the browser, API and database, see [exam update confirmation](tasks/exam-update-confirmation.md).

Implemented the user's navigation corrections on PR #33's branch. Exams→New/Edit owns inline settings and automatic saved-ID binding; `/instructor/students` is a separate left-sidebar page with its own roster picker/CSV workflow. Mobile header navigation mirrors desktop. Stable settings slot outside the content form preserves drafts/controller through receipts; sidebar roundtrips preserve independent roster recovery; new exams reset prior IDs/settings. Root/API/component guides and PR navigation instructions updated.

Current local frontend: **1,267 tests**, lint/TS, production/all-five artifact guards pass. Unchanged backend581/SQL93 remain previously verified. Compiled actual-route7 grouped checks and comprehensive mock5 flows pass at1280/375/320 with intercepted synthetic writes/no external requests/errors. A real instructor sign-in and read-only navigation check also pass after restarting stale local Vite5173; no application data writes sent, and no credential values preserved. New PR head still needs push/CI/Pages/conflict read-back. Existing hosted-write/SQL acceptance limits remain; no main merge or provisioning.

Publication evidence: implementation `dd80a58` pushed to PR #33; Backend/Frontend/Pages CI all pass. Hosted Builder navigation preview5 broad flows pass at1280/375/320 without external requests/errors. Independent settings/My Exams/speech20 regressions pass; route/mode/lifecycle audit has no blocker. PR title/body now give exact navigation; still MERGEABLE/review required with Anil requested. Final docs-only head needs independent CI read-back; hosted application-data writes remain untested.

## Update 2026-10-24 — Integration with merged main PR #32

Normal merge of main `c30f9f4` preserves list/create/edit/rubric/sample-answer functionality alongside mounted settings and roster. Local main is fast-forwarded too. Added synchronous shared write/navigation locks, exact matching settings revision handoff without draft replacement, fresh content GET before PUT (including submission-lock checks), and content-save invalidation requiring explicit settings reload. Old handoffs cannot block a newly reopened editor; blocked cached settings retain edits through exam switches. Preview uses the same components and preserves publication/roster across content updates.

Merged-tree local suites: **1,249 frontend + 581 backend + 93 SQL = 1,923 passes**; lint/TypeScript and normal production/all-five PR artifact guards pass. Compiled integration11steps passed with synthetic Auth/intercepted bearer responses on actual/instructor, exact settings→content revision handoff, retained dirty values, freshGET/noPUT on lock change, URL reload and partial/error/unknown roster flows. Existing settings/My Exams/speech20/Builder9/roster regressions pass at1280/375/320 with no external requests/page errors/mic. No hosted SQL/data/resources/secrets or main merge; upstream hosted reports below are attributed history. Human guide: `docs/frontend/instructor-exam-setup.md`. Final dev eight-step flow on port5198 passes too; confirm process availability before reuse.

Published implementation `7ad006b` as open/non-draft PR #33 to main, Anil requested. GitHub reports MERGEABLE against main `c30f9f4` at creation; review still required. CI/Pages running at this documentation checkpoint; read back the final pushed head and verify its hosted mock after deployment. This is publication of frontend code/review fixtures, not real database/cloud acceptance or permission to merge main.

Later head `1353f10`: Backend/Frontend/Pages CI all green, hosted PR33 Builder/settings/roster mock eight-step browser flow passes, and independent compiled fresh-editor-remount variant12steps passes with no external requests/page errors. Local server moved from temporary5198 to CORS-supported5173; mock eight steps and actual signed-out login pass. Ignored public frontend configuration added locally; no secret values retained in memory. Final documentation follow-up still requires latest-head CI read-back.

## Update 2026-10-24 — Real instructor settings/roster integration checkpoint

On new main-based `feat/instructor-settings-roster-integration` (main pulled first to `c779524`), implemented actual/instructor setup with independent saved settings/graders/roster reads, exact revision PUT, reviewed partial roster POST, retained data/dirty drafts on failure, safe explicit GET reconciliation and stale/pending/context guards. Create callback opens setup only after verified creation; saved picker/URL IDs enable reopening. Existing Builder review entry now reuses setup with synthetic in-memory success/failure/partial/lost-reply fixtures; normal production excludes it. No backend/schema/cloud/dependency/secret or hosted-data change.

Verified before incoming PR #32 main sync: **1,155frontend +581backend +93SQL =1,829 passes**, lint/typecheck, normal/combinedfive guards; compiled actualroute + integratedpreview9steps and all older preview regressions pass1280/375/320, no real HTTP/Auth/mic/storage calls or page errors. Actualroute automation intercepts APIs using synthetic SDK session, not real users/Supabase persistence. No main merge or remote publication yet. Current main changed to `c30f9f4` (rubric/editor PR #32) during work; checkpoint, integrate its full editor/list flow and revalidate rather than publishing a conflicting/stale PR. Human guidance updated outside AI-only bank.

## Update 2026-10-24 — Tasks 7.6, 8.5 and hosted roster

| Item | Status | Evidence |
| --- | --- | --- |
| 7.6 roster-upload tests | 298/298 pass locally (SQL 32, backend 21, frontend 245) | Local runs on `7ecfca6` |
| 8.5 exam-retrieval tests | 254/254 pass locally (SQL 13, backend 32 + 13, frontend 196) | Local runs on `7ecfca6` |
| Hosted exam 1 roster: synth01–60 active, exam published | Done by user via SQL Editor | Read-back 60 rows; RPC returns exam for synth01 |
| Hosted `GET /Exams` as a real student in the browser | Done for synth01 (200, exam 1 shown) | Playwright screenshots 1280/375 px, 2026-10-24 |
| Hosted roster write through the API | Not verified | — |
| `StudentListUpload` mounted in Exam Builder | Pending at that upstream checkpoint; implemented by later instructor integration above | Source/tests, separate from hosted-write proof |

## Update 2026-10-21 — Task 6.6 rubric editor

| Item | Status | Evidence |
| --- | --- | --- |
| Rubric editor: add/remove criteria and levels, points, descriptions | Done locally | Vitest + Playwright on built preview |
| Per-question sample answers in the form | Done locally | Form view tests; Playwright payload check |
| Reopen: `/instructor` exam list → `GET /exams/{id}/content` → edit → `PUT /UpdateAssignment` | Done locally; list/read unit-tested only | No signed-in browser run |
| Acceptance: three criteria, edit levels, reopen | Passed on mock preview (1280, 375 px) | Hosted run pending SQL 13–16 install |
| Commit / push / PR | Pending (user) | Branch `feat/rubric-editor` |

## Update 2026-10-21 — Task 5.2 PR #25 rebased

| Item | Status | Evidence |
| --- | --- | --- |
| Rebase `feat/sample-rubrics-roster` onto main `c779524` | Done locally; push pending (user runs it) | Conflicts only in docs/memory files |
| PR #25 review/merge | Pending | |

## Update 2026-10-18 — Task 5.2 sample rubrics and synthetic roster

| Item | Status | Evidence |
| --- | --- | --- |
| Three sample CS rubrics in `database/seed_data/rubrics.json` | Done | Validated by `validate_rubrics()`; original wording, no copied rubric text |
| 60-student synthetic roster + deterministic generator | Done | `generate_roster.py --check` passes |
| Seed validates files before any network call; loads roster and rubrics idempotently | Done | 20 unittest tests pass locally (`python3 -m unittest discover -s database/tests -p "test_*.py"`) |
| Existing six test accounts left unchanged | Done | Unit test asserts no PUT/PATCH; hosted run printed `kept` for all six |
| Acceptance 1: 60 students enrolled in test course | **Passed (hosted dev, 2026-10-18)** | SQL Editor: synthetic 60, total students 62 |
| Acceptance 2: every criterion has ≥ 2 levels | **Passed (hosted dev, 2026-10-18)** | SQL Editor: 11 rows, all ≥ 2, top level = max_points |
| Local Supabase (`init_db.sh`) run | Not done | User seeded hosted directly; local Docker path untested for this change |
| Commit / push / PR | Pending | Branch `feat/sample-rubrics-roster` |

## Current-main state — 2026-10-21, `3cf3f48` / merged PR #30

User asks to refresh main's current state in the memory bank, without merging speech PR #29. Main includes the roster implementation/read-only hosted-verification handoff plus newly merged Exams API. Source confirms `GET /Exams`, create201/update/content routes, new service/repository/strict schema modules and SQL13–16 student visibility/transactional exam-content functions. Existing student My Exams and create-only instructor Builder now have matching backend contracts; older endpoint-missing claims below are superseded, not evidence of present state. Admin remains a placeholder; grader/parser and integrated saved-exam settings/PDF/roster editing UI remain absent. Speech/confirmation stays on PR #29 only, not main.

Verified main Actions: **767 frontend + 581 backend + 93 synthetic local SQL = 1,441 passes**, runs `39683592635`/`39683592638`/`39683592484` all SUCCESS. Fresh public Pages200, Worker health200/version `962f68f` (matches the main deployment's path-history smoke check), unauthenticated GET/Exams401. No credentials, authenticated student/instructor data, R2 object or SQL was used/written by these probes. Green deployment/health does not verify hosted function installation; sections13–16 hosted-installation/rollout verification and two-real-student/create/update/save-reload acceptance are pending. Source includes Anil's dated local Worker+Supabase create check; preserve attribution rather than claiming new hosted proof.

Integrated latest main unchanged into existing speech branch after `2e13d59` (the previous memory conflict-resolution head, whose Backend/Frontend/Pages CI passed). Preserve main's backend/SQL/contracts exactly and all feature frontend speech sources, no force push or main merge. Local **938 frontend + 581 backend + 93 SQL = 1,612 passes**, lint/TypeScript; separate from main's1,441 CI total. Previous normal/all-five build guards apply to unchanged frontend sources. Four EOF blank-line warnings are inherited unchanged from PR #30; own memory whitespace/marker checks pass. Real microphone, parser/persistence, hosted SQL authorization, roster partial-response adapter and invite-race gates remain open. No migration/seed/reset or cloud secret/resource changes.

## Update 2026-10-21 — Memory-only main-to-speech reconciliation

User requests resolving memory-bank conflicts on existing PR #29. Preserved remote `e1fbe17` before integrating latest main `7dc9872`, including the upstream roster hosted-verification report from PR #31. Resolve all four shared memory files by retaining both speech/confirmation and roster histories, not choosing one side wholesale. Executable sources, SQL, workflows and dependencies match existing remote feature head; no new feature, hosted write, cloud release or main merge is performed by the local resolution. Dated approvals/CI/results below are historical; recheck the new pushed head independently.

Keep the acceptance distinction: 14.1 is synthetic-browser tested, not real-microphone verified; 14.3 is sample confirmation with an injected local handler, not parser or real persistence. Main reports roster functions and GET authorization verified read-only, not hosted POST/PUT acceptance. Partial-upload `rejected` handling in task7.5 and invite-race work remain pending; old 1,231 totals predate roster tests.

Resolved-tree verification: **938 frontend + 285 backend + 61 local SQL = 1,284 tests passed**, lint/TypeScript, ordinary-production all-five exclusion and combined all-five inclusion guards. Conflict/index/whitespace checks pass, independent read-only audit finds no blocker, all executable sources match `e1fbe17`, and the incoming rollout report matches main exactly. Existing Vite/Starlette warnings and PGlite target/concurrency limitations persist. No new browser/microphone/hosted-data checks. Check the pushed merge head's CI/mergeability/review status separately; local tests and old publication runs do not automatically prove it.

Source-qualified follow-ups: the task7.5 adapter needs the actual `revision`, nullable-name and rejected-index/partial-count envelope, not just a single extra field. The missing tracked initial migration is not by itself a failed `init_db.sh` path: that script prepares it when needed. Hosted SQL rollout authority/documentation remains unresolved; no migration/reset/script execution is part of this resolution.

## Historical speech evidence — October21, before roster sync

## Update 2026-10-21 — Task 14.3 reusable confirmation and sample preview

Published/verified implementation `3911c2b` in existing PR #29. Backend/Frontend/Pages runs `39642697673`/`39642697998`/`39642697965` passed; production-only reused tests skip intentionally, unchanged SQL CI path-filtered. Hosted new confirmation11 and existing speech20 synthetic checks pass at1280/375/320, zero real microphone/external HTTP/page errors; speech HTML/PNGs200 and source-byte-identical. PR read-back OPEN/non-draft/MERGEABLE against `23590a4`, REVIEW_REQUIRED, Anil/Wei-Ju/Rahil requested. No main merge or real persistence acceptance. This docs/memory follow-up records evidence; verify its newer head independently, not from old run IDs.

Implemented on existing task-14.1 branch for PR #29, not a new task PR or main merge. New controlled `VoiceCommandPreview.tsx`/CSS, immutable proposal validator/lifecycle helper, 70 component/controller tests and two preview tests. Confirm alone invokes the injected reviewed-snapshot handler; Cancel/global IME-safe Escape discard before dispatch, invalid Dismiss invokes neither callback. Repeated/same-ID mutation/stale-context/async-interruption checks and per-context unknown-outcome locks are local safeguards, not exactly-once persistence or authorization. Pending callbacks cannot be undone; real parent/server must retain operation and reconciliation state across component remounts/page reloads.

Extended existing speech review entry with a separately labelled synthetic command section beside keyboard grading, sample targets/outcomes/handler counters/reload. No parser14.2 integration, automatic speech actions, real grader or grading save API; actual hosted save/reload remains pending. Unchanged production App/auth/shared API/speech modules, backend/SQL/infra/workflow/dependencies. Same PR-only speech flag protects the demo; production marker guard extended. Explicit control labels corrected from actual browser observations. Human guides remain outside this AI-only bank; no credential/audio/transcript/student-data preservation.

Verified locally: **938 frontend + 264 backend + 29 local SQL = 1,231 tests**, lint/TypeScript; normal all-five exclusion, speech-only isolation and all-five inclusion. New compiled confirmation11 assertion steps, old speech20 and all four other preview regressions pass at desktop1280/mobile375/narrow320, no real mic/external HTTP/page errors. Captures inspected in temporary storage only; existing speech HTML/PNGs still200 and byte-identical. Existing Vite chunk-size/Starlette warnings and PGlite target/concurrency limitations persist. Main API read-back remains `23590a4`; starting PR83head green/mergeable is historical, not proof for this addition. User authorizes same-branch push; verify new-head CI/Pages/merge state before claiming publication complete. No main merge or backend/data/cloud mutation is performed by local verification.

## Update 2026-10-19 — Merge new main into the speech task

User requested syncing task 14.1/PR #29 with new main `23590a4`, which merges the task-6.5 Builder. Integrated into the existing feature branch without rewriting history or merging to main. Seven shared config/doc/memory conflicts preserve both speech and Builder histories. App, InstructorHome, course loading, authenticated GET/POST client and exam-list adapter match new main; speech controller/hook/button/hold code is unchanged. All five conditional previews and PR-only workflow flags/guards/links remain independent; YAML parse/structural assertions pass. The Builder is not a grader; no new speech mounting is invented.

Merged local verification: **866 frontend + 264 backend + 29 SQL = 1,159 passes**, lint/typecheck, normal all-five exclusion, speech-only and Builder-only isolation plus all-five inclusion. Compiled speech20, Builder9 and existing settings/roster/My Exams browser checks pass at 1280/375/320 with zero real mic/preflight/external requests/page errors; speech HTML/PNGs returned 200 and byte-matched source. Incoming normal bundle triggers a non-blocking 500 kB Vite warning; existing Starlette/PGlite limitations remain. Recheck pushed-head CI, hosted speech/PNGs and merge conflicts rather than using earlier green runs as evidence. Preserve reviewer requests/protection; no approval or merge is fabricated. Memory remains AI-only; human setup is in READMEs/the guide, without credentials/audio/transcripts/student data.

## Verified 2026-10-19 — Task 14.1 PR #29 and public review screen

Implementation `3d6c624` is pushed; [PR #29](https://github.com/Ulrixon/VIVA/pull/29) is OPEN/non-draft, MERGEABLE against main `f21cee1`, review required, with Anil/Wei-Ju requested. Backend `39320212308`, Frontend `39320212094` and Pages `39320212077` checks passed on that head. Production-only reused tests skip intentionally on PRs; unchanged SQL CI did not trigger. Local 1,102-test evidence and all build guards remain valid; no production App/backend/SQL/infra/dependency change.

Verified hosted [speech preview](https://pr-29.viva-dev.pages.dev/previews/speech-capture/) passed all 20 deterministic browser steps at desktop/375/320, zero mic/preflight/external requests/page errors. HTML and three synthetic desktop/mobile/error PNGs returned 200; PNGs are image/png and byte-identical to source captures. Public Pages PNG URLs are embedded in the PR because the repository is private. Guide/README and AI memory record this verified implementation snapshot; docs-only follow-up heads need their own CI/merge checks.

Real microphone/provider words/physical release and production grader mounting remain pending, not established by fake events. No teammate approval, merge/auto-merge, backend/SQL deployment, cloud provisioning/secrets or student-data mutation occurred. The only deployment is the requested normal Pages PR review artifact. AI bank remains continuity-only and stores no audio/transcript content, real student records or credentials.

## Update 2026-10-19 — Task 14.1 review-preview publication preparation

User explicitly requested a preview screen, then updating memory and creating a PR. The existing speech screen is now wired into Pages PR-only builds with a deployment-summary link, separate screenshot plugin and artifact guard. Three committed-intended browser PNGs show only synthetic final words, unsupported-browser mobile keyboard grading and permission-error typed-save recovery; fake recognizers exist only in the temporary harness, never in shipped preview code. Normal main artifacts exclude speech HTML/demo/captures, with existing three review entries preserved. No backend/schema/infra/dependency/secret or production App change.

Rechecked 809 frontend tests, lint/typecheck and normal/speech-only/all-four build guards; fresh dev synthetic browser check passes 21 logged steps including screenshots, with no real mic/external requests/page errors. Earlier unchanged-base backend264/SQL29 passes remain dated evidence. Visual captures were inspected. Publish the reusable/frontend scope with real microphone/provider and actual grader mounting still pending; read back the new PR/head's CI, hosted preview and conflict state before marking publication verified. No merge or production/backend deployment is authorized.

## Update 2026-10-19 — Task 14.1 on current merged main

Created fresh local `feat/task-14-1-push-to-talk` directly from fetched/pulled main `f21cee1`. Prior local speech work is safely committed on `feat/push-to-talk-speech` at `71ec4d8`; port commit `1b21d76` retains reusable recognition/controller/hook, held pointer/key button, typed-grading local preview and 99 tests. Resolved shared documentation/AI-memory/Vite conflicts without changing new main's real My Exams/auth/routes, three existing previews/plugins/guards, backend refactor, consolidated SQL, workflows or dependencies. Main includes PR #23 and October 18 API proposals; earlier separate/draft/no-contract snapshots below are dated history, not current facts.

Current-base verification passed: **809 Vitest + 264 pytest + 29 SQL = 1,102 local tests**, lint/typecheck and normal/speech-only/all-four-preview build guards. Compiled synthetic browser checks passed 20 speech assertion steps, all three existing preview regression scripts, standard/prefixed/unsupported capture, normal release versus cancel, delayed startup/stale events, permission/service errors and independent typing/save at 1280/375/320px. Zero real mic/preflight/external requests/page errors; temporary synthetic PNGs visually inspected, not committed. SQL remains PGlite PG18.6/WASM/single connection, and one existing Starlette warning persists.

Human guide/READMEs now describe the fresh branch and current verification. AI bank records only status/decisions, never audio/transcripts/student records/secrets. Manual dev preview left on loopback 5196 and HTTP 200 checked; recheck process availability later. No production grader exists: real supported-browser microphone/provider acceptance and actual grader integration remain pending, not proved by fake recognition. No push/PR/deployment or backend/SQL/infra/secret/cloud/data mutation is authorized/performed by this request; the branch is local only.

## Update 2026-10-15 — Task 8.4 review status only

At user request, PR #23 is marked ready for review (OPEN/non-draft), unchanged source head `589cf72`. GitHub read-back confirms Anil/Rahil requested, MERGEABLE/no conflicts against main `b6a9f14`, review required, and existing Backend/Frontend/Pages checks green. Skipped production-only reused tests remain intentional. Description now removes keep-draft language while preserving real endpoint/DTO/hosted-account gates and backend-before-merge sequencing. No approval or merge is claimed; protection remains in force.

No PR source commit/push, deployment, cloud/data or task-14.1 speech-code change occurred. Remained on dirty/local `feat/push-to-talk-speech` and preserved all its work, updating AI memory locally for continuity. Earlier draft-ready/clean-checkout claims retain publication dates, not current status authority.

## Update 2026-10-15 — Task 14.1 local speech capture

Pulled main `b6a9f14` and created `feat/push-to-talk-speech` at user request, without copying separate task-8.4 PR #23. Main now includes signup, role guards, settings/PDF and student-list PR #22; a real grader screen is absent. Scope: reusable speech controller/hook/button plus a local manual preview with independent typed notes/sample score/save, not a fake production grading screen or command interpreter.

Implemented dependency-free speech lifecycle controller, React hook, held pointer/keyboard button, pure hold-ownership helper and independent final/interim/status/error output. Supports standard/prefixed detection, normal release/late finalization, cancel-before-permission/start, stale-event suppression and lifecycle cleanup without auto-restart. Browser-provider privacy notice precedes start; capture has no commands/grade edits/app audio persistence. Local preview reuses actual code with typed notes, explicit final-text insertion, sample score and React-only save. User confirmed no grader branch for now; actual integration is deferred.

Verified local **517 frontend + 264 backend + 29 SQL = 810 tests** (99 new frontend), warning-free lint/typecheck, normal production build with all exclusion guards, speech-only build with the other demos excluded, and combined existing/settings/roster/speech preview guards. Compiled browser script passed standard/prefixed/unsupported modes, primary pointer/focused key holds, repeat/modifier/composition guards, final/interim/release/explicit insertion, keyboard draft/score/save, cancellation/lifecycle loss, delayed permission/stale callbacks, error fallback and 1280/375/320 layouts. Zero external requests/mic preflights/page errors; screenshots with synthetic UI data were visually inspected in temporary storage only. Existing settings/roster compiled regression scripts passed too. Independent lifecycle/UI audits found no concrete blocker. One existing Starlette warning persists; SQL tests remain PGlite/PG18.6/WASM/single-connection. Existing App/auth/backend/schema/infra/dependencies/Actions workflow stay unchanged. Fake events are not real microphone, provider accuracy or production grading proof.

Human guide: `docs/frontend/speech-capture.md`. AI bank preserves only dated decisions/status, not recordings/transcripts/credentials/student data. No push/PR/deployment or cloud/data writes are performed by this task.

Final clean dev and compiled browser reruns each passed 20 deterministic assertion steps without mic preflight/external requests/page errors. Compiled test server stopped, local manual dev preview left on loopback5194. Physical microphone/vendor transcription and actual grader integration remain unverified/deferred. Work is local/uncommitted on the new branch, not published.

Memory status updated: 2026-10-15 (task 8.4 draft PR #23/hosted sample preview verified). AI memory only; current implementation/tests/Git/live read-back take precedence.

Memory status updated: 2026-10-19 (task 6.5 Exam Builder form, local). AI memory only; current implementation/tests/Git/live read-back take precedence.

Incoming upstream memory status: 2026-10-21 (roster API merged; hosted read path verified, main/PR #31 report). AI memory only; source/tests/Git/live read-back take precedence. The resolution did not rerun hosted checks.

## Update 2026-10-21 — Roster API merged and verified on hosted (tasks 7.3, 7.4)

PR #27 merged 2026-10-21 (`03e33b2`), and the Backend deploy run succeeded. On hosted, the roster functions match merged main, the `auth.users` grant check passed, and `GET /StudentList` returned 200/403/401 for instructor/student/no token. No SQL was applied; the functions were already installed. Not done: hosted write checks for POST/PUT, the 7.5 adapter update for `rejected`, and Anil's `claim_roster_invites` race fix.

## Historical update 2026-10-19 — Task 6.5 Exam Builder form (before merged PR #28)

Implemented locally on `feat/exam-builder-form` (from main `f21cee1`), not yet committed. The `/instructor` home now shows the Exam Builder (title, course menu from the instructor's own enrollments, instructions, add/remove questions) with client validation and a `POST /UploadAssignment` adapter. The endpoint does not exist yet (Anil, task 6.4), so a real submit currently fails with "endpoint is not ready". A PR-only mock preview at `/previews/exam-builder/` demonstrates the acceptance flow. 767 frontend tests, typecheck, lint, all four build guards and a Playwright desktop/mobile flow passed on 2026-10-19. Full acceptance (a real exam row with two questions) waits on task 6.4 and a hosted instructor check.

## Update 2026-10-19 (later) — Roster partial upload; PR #27 rebased

Rebased `feat/roster-api` onto main `23590a4` after PR #24/#26/#28 merged, then implemented the VIVA team decision that `POST /UploadStudentList` saves valid rows and returns `200` with `rejected` (PUT stays all-or-nothing). Local verification at `22e9cf4`: **61/61 SQL + 285 pytest**. Final whole-branch review: no Critical; one test gap fixed test-first. Not done: CI on the pushed head, hosted SQL rollout, hosted `auth.users` grant check, Anil's approvals, Cheng-Shun's 7.5 adapter update for `rejected`.

## Update 2026-10-19 — Roster API draft PR #27 (tasks 7.3, 7.4)

Implemented on `feat/roster-api` (stacked on PR #24, contract from PR #26), published as draft [PR #27](https://github.com/Ulrixon/VIVA/pull/27) at `7af2f52`. Local verification: **59/59 SQL (PGlite, single connection) + 283 pytest**. Final whole-branch review: no Critical; trimming and REVOKE-placement findings fixed test-first. Not done: CI result, hosted SQL rollout, hosted `auth.users` grant check, Anil's approvals, rebase after PR #24 merges.

## Update 2026-10-15 — Integrated and published draft PR #23

User approved task-8.4 draft PR, browser images and memory preservation, then checking merge conflicts after PR creation. Committed previous implementation as `5f7d9ec`; latest fetched main is `b6a9f14` with merged PR #22 student-list and PR #18 Sprint-1 memory. Resolved the normal main-to-feature merge by preserving both feature sources and histories, all three separately gated previews and their artifact guards. Added the human review guide and four synthetic desktop/mobile/empty/error screenshots, emitted only for the student-exams preview. Published integration `09e5ea5` as draft [PR #23](https://github.com/Ulrixon/VIVA/pull/23), OPEN/MERGEABLE against main, not merged or approved; draft/protection accounts for `BLOCKED` merge state.

Confirmed local verification: **710 frontend + 264 backend + 29 SQL = 1,003 tests**, lint/typecheck, configured normal build with all three exclusion guards and all-preview build with all three inclusion guards passed. Four PNGs were visually inspected. All three compiled preview browser scripts passed desktop/375/320 interactions with zero external requests/page errors. Actual App `/student` route also passed three synthetic Supabase SDK sessions with intercepted exact bearer-authenticated `/Exams`, not real Auth/accounts or server eligibility. Backend/schema/infra/dependencies match main; one existing Starlette warning remains, and SQL tests use PGlite PG18.6/WASM/single connection.

All three single-flag builds passed their own inclusion and the other two exclusion guards. Hosted CI passed on `09e5ea5`: Backend `38840051309`, Frontend `38840051281`, Pages `38840051380`; production-only reused test skipped intentionally, unchanged SQL CI path-filtered out. [Hosted sample preview](https://pr-23.viva-dev.pages.dev/previews/student-exams/) passed full A/B/empty/failure/retry/account-switch/responsive browser flows with no external requests/page errors. Four screenshot URLs returned 200/image/png and byte-matched source captures. The PR embeds those public synthetic Pages images because raw GitHub URLs cannot be fetched anonymously from the private repo. A docs/memory-only follow-up records this evidence; recheck its newer head's CI/mergeability rather than assuming old run IDs prove it.

Full task-8.4 hosted gate is unchanged: proposed DTO, missing uppercase endpoint and no real hosted two-account/empty-account eligibility proof. No backend/schema/infra/dependency/data/secret change or actual main merge is performed by this publication scope.

## Historical local snapshot — October 14

Memory status updated: 2026-10-14 (task 8.4 student exam list on `feat/student-exam-list`, from main `31af578`). This is AI-session memory only; newest evidence supersedes earlier feature-branch snapshots, not the remaining hosted task gates.

## Update 2026-10-14 — My Exams frontend and explicit backend dependency

Implemented locally on the new branch, not pushed/opened as a PR: actual `StudentExamsPage.tsx` mounted at `/student`, read-only authenticated transport using existing Supabase sessions, proposed DTO decoder, title/deadline/submission presentation, loading/empty/error/retry/refresh, immediate old-account removal and stale/canceled response protection. No backend/database/infra/package/lockfile changes. Latest pulled main `31af578` includes merged signup PR #17, settings PR #20, PDF PR #19 and role guards PR #21; unmerged task-7.5 implementation is not included.

Independent synthetic sample entry covers A/B own eligible lists and active states, an empty account, loading, service/permission errors, retry, wrong identity/unpublished response rejection and refresh reset. Separate Vite flags permit both settings and student preview builds; Pages enables sample UI only for PR artifacts. Normal production contains the real My Exams page/GET adapter and excludes sample HTML/provider/accounts. Human instructions/provenance/contract/coordination are in `docs/api/student-exams.md` and READMEs, not this AI memory.

Verified October 14: **465 Vitest + 264 pytest + 29 SQL = 758 local tests passed** (292 new frontend tests). Lint/typecheck, configured ordinary build/production guards, combined preview build/guards and independent settings-only/student-only flags passed. Compiled My Exams and existing settings previews passed Chromium interactions at 1280/375/320px without overflow/external requests/page errors. Actual App `/student` route passed with three synthetic Supabase sessions and intercepted exact bearer-authenticated `GET /Exams`; A/B separation and successful empty observed. These are local synthetic integration checks, not real Supabase Auth or hosted eligibility proof. Existing Starlette warning persists; SQL tests remain PGlite PG18.6/single-connection, not hosted version/concurrency checks.

**Full task 8.4 remains pending:** no agreed Rahil/Anil JSON found; uppercase route absent in repo and live unauthenticated routing probe returned HTTP 404. Lowercase task-6.7 per-course `/exams` is not substituted. Proposed fields, row cap and state labels need team review; backend must enforce active profile, present course-student membership, active roster and publication, with only caller's active attempt. The schema has no enrollment-active flag. Two hosted student accounts and a no-exams account still need real endpoint verification. No cloud release, real accounts/student data, SQL/schema, secrets, infrastructure apply or PR merge was performed.

## Historical task-7.5 snapshot imported from main

Memory status updated: 2026-10-14 (task 7.5 PR/hosted mock preview verified). This is AI-session memory only; the newest block supersedes earlier draft/local-only/open-PR snapshots. Verify implementation/cloud claims independently.

## Task 7.5 publication handoff — 2026-10-14

User now authorizes branch push/PR and asks for frontend preview. Publish the tested reusable/mock scope with its pending real-task gates explicit; ready for review is not full task completion or permission to merge. Main remains `e208e85`; no existing task PR found. Request Rahil/Wei-Ju and use the normal synthetic-only Pages PR artifact, not an independent backend/database deploy. Existing 687 local tests and browser/build checks are preserved; recheck frontend publication checks and new-head CI/preview after pushing. No production mount, backend/schema/dependency/credential or student-data change.

Publication verified: implementation `0443bbd`, [PR #22](https://github.com/Ulrixon/VIVA/pull/22) open/non-draft/conflict-free, Rahil/Wei-Ju requested, review required/unmerged. Hosted Backend `38642401589`, Frontend `38642401417`, Deploy frontend `38642401503` passed; production-only reused test skipped intentionally, SQL workflow not triggered by unchanged database paths. Reviewer [mock entry](https://pr-22.viva-dev.pages.dev/previews/student-list/) passed full synthetic desktop/375/320 browser flows with zero external requests/page errors; both sample CSVs 200/text-csv. Local 687-suite evidence unchanged, frontend394/lint/preview builds rechecked before push. A docs/memory-only follow-up links PR/preview; verify its newer head's CI separately. No main merge or real hosted roster persistence occurred.

## Earlier task 7.5 mock implementation — 2026-10-14

User explicitly authorized proceeding with mocks after unavailable format/API/Builder dependencies were raised. Implemented locally on `feat/student-list-upload`: reusable file/preview/row-feedback/Confirm section/CSS; isolated bounded provisional CSV parser/types; injectable authenticated POST adapter; canonical/latest-parent-roster preservation helpers; synthetic per-exam manual preview/sample files/failure/concurrency controls; PR-only build flag/Pages artifact guards; human docs and AI memory. No backend/schema/credential/dependency changes, real student data, branch push/PR or hosted roster write.

Verified: **394 frontend (245 new) + 264 backend + 29 local SQL = 687 tests passed**; lint/typecheck, normal build/preview exclusion and flagged build/preview inclusion passed. Browser checks at 1280/375/320px pass with no external requests/errors: valid and invalid selection, physical-line/duplicate feedback, explicit confirmation, old roster+draft retained on failures, one submit/repeated skips, 403/422/unknown outcomes, unsaved/loading, unsupported files, stale read/exam switch isolation, cancelled-write retry lock, concurrent additions and failed parent refresh, memory reset. Existing Starlette warning remains; prior npm audit findings were not upgraded. Browser tests use a temporary existing Playwright runtime, not added project dependencies or CI.

Mock assumptions remain clearly labelled: UTF-8 CSV email required plus optional full_name/sis_user_id, 1 MiB/1000 rows, add-only import/no removal, proposed JSON envelopes, all unknown mock accounts become pending invites. Rahil contract agreement is not fabricated. Real Builder/API/reload/reconciliation registry outside component, backend transactional authorization and hosted persistence/reload/rejection acceptance remain pending. Source/docs/memory are local uncommitted work; no cloud acceptance is claimed.

## Earlier task 7.5 preparation — 2026-10-14

Pulled main `e208e85` and created local `feat/student-list-upload`. GitHub confirms task-6.7 PR #20 merged into main at that commit (17:51:25 UTC), superseding earlier open-PR notes. Task 7.5 requests selection/preview/row validation/Confirm to `/UploadStudentList`, retained existing roster on failure, coordination with `/UpdateStudentList`, and mocked API response tests.

Current main has only an instructor-home placeholder and no roster upload/update implementation or agreed parser format/payload. The explicit Rahil format/column-agreement prerequisite and missing exam setup branch were raised with the user. No parser/UI implementation, task tests, PR/push, accounts/schema/roster writes or independent cloud release have occurred. Preparation is not completion. Existing schema distinguishes active/removed assignments and pending invites; do not reject emails solely because no account exists or interpret upload as destructive replacement without agreement.

## Update 2026-10-14 — Second main-to-feature integration

PR #20 at `38ebc8e` became conflicting after main merged task 4.6 role-route guards (PR #21) and revised task 9.2 upload contract (PR #10), reaching `d8c8186`. User requested resolving again. Four doc/memory conflicts retain both task histories; executable frontend additions auto-merge unchanged from main. Preserve the existing independent mock settings preview, both reusable controls, shared backend CORS/auth regressions and settings SQL/CI. No real Builder mounting, agreed whole-form contract, hosted migration or full-task acceptance is claimed.

Verified locally October 14: **264 backend + 149 frontend + 29 SQL = 442 tests passed**, lint/typecheck, normal build/preview exclusion, flagged build/preview inclusion, and compiled mock browser interactions at 1280/375/320px without external requests or page errors. Backend/SQL/preview source is unchanged; new route sources and student upload contract match main. Narrow compatibility fix aligns root frontend package/lock engines and README to Node 22.22+ required by locked react-router 8.4.0; CI uses Node 24. Existing Starlette warning and npm audit findings (two critical/one moderate) remain, not upgraded in a conflict-resolution task.

Commit/push a normal merge commit, then recheck current-head GitHub tests/deploy preview and conflict-free state; old green runs do not prove the new head. Keep main untouched and reviewer protection in force. No cloud/data/schema writes or independent backend deployment occur in this resolution.

## Update 2026-10-13 — Combined branch conflict resolution

User confirmed task 6.7 / PR #20 as the intended target after initially saying 6.9. Current main `a73bffd` merges PR #19 upload implementation; PR #20 was `CONFLICTING` at `4674394`. Merge main into the feature branch, preserving upload+settings modules, dependencies, R2 binding, both frontend controls, mock preview and all dated AI-memory facts. Resolve nine conflicting app/doc/memory files explicitly. Critical semantic fix: keep one CORS middleware for both routers, with GET/PUT/POST and Authorization/Content-Type/X-Filename on production/local/numbered-PR origins, credential cookies disabled. Combined regression tests/CI must pass before pushing the resolution.

PR #20 is non-draft; before the update GitHub showed an approval and Anil pending. A new push can dismiss approval; fresh teammate approval/last-push review remains required. This does not merge the PR into main or install settings RPCs. Full Builder integration/API agreement and hosted acceptance are still pending. Historical task-6.3 checks below remain valid dated records, not fresh October 13 cloud checks.

Verified locally October 13 after resolution: **264 backend tests**, including **31** new merged-router/CORS/auth regressions; **127 frontend tests**; **29 SQL integration tests**. Frontend lint/typecheck, ordinary production build/preview exclusion, flagged preview build/inclusion, and Python Worker dry-run packaging (~11.4 MiB modules, both features/R2 binding present) passed. Compiled mock preview interactions at 1280/375/320px passed with zero external requests/errors. One existing Starlette/httpx deprecation warning remains. Main's upload modules/dependency lockfile/R2 configuration are unchanged; feature's App/panel/migration/preview config are unchanged. Git marker/whitespace scan passed; hosted current-head CI/mergeability must be verified after the resolution push. No SQL/objects/accounts/backend release were written by this validation.

## Follow-up 2026-10-12 — Complete task-6.7 handoff

User requested complete AI-memory preservation followed by a PR update for merge review. Implementation and visual-preview scope are complete; full task 6.7 application/hosted acceptance is not.

| Area | Preserved state |
| --- | --- |
| Frontend | Actual controlled settings panel, scoped Figma-derived CSS, timezone/DST-safe helpers, grader selection/revision payload helpers, parent-owned authenticated saved-exam API adapter; not mounted in App/real Builder |
| Backend | Five authenticated saved-exam settings/eligible-grader/visible detail/list routes, strict validation, server-only HTTP RPC repository, sanitized errors, Pages/local CORS |
| Database | Five service-role-only invoker RPCs reuse `exams`/`exam_graders`; active course authorization, coherent reads, all-or-nothing settings/assignment save, revision checks, filtered student/assigned-TA visibility; local migration remains unapplied to hosted Supabase |
| SQL tooling | PGlite 0.5.9 DEV-only locked package, PG18.6/WASM synthetic integration tests and failure propagation; single-connection/different-target-version limits explicit; credential-free path-filtered database CI |
| Review preview | Dedicated HTML + separate DOM mount, real component with mock-only scenario/roster/failure/save/payload controls, reset on refresh, no Auth/API/R2/browser-storage calls; synthetic desktop/mobile/error PNGs and Figma comparison |
| Build/deploy | PR-only Node flag enables multi-page entry and PNGs; normal builds exclude them; artifact guard before Pages upload; PR head checkout and preview URL summary; backend CD unchanged and auto-runs only after backend changes reach main |
| Docs/memory | Root/frontend/backend/database READMEs, proposed settings contract, manual preview/design comparison; AI-only README/active context/progress/architecture/dated decisions, with no secrets/student data |

Evidence before this docs-only update: head `447189b` has green hosted Backend tests `38320731143`, Frontend tests `38320731014`, Database tests `38320731028`, Deploy frontend `38320731477`. Local totals: 89 pytest, 84 Vitest, 29 real SQL tests; lint/typecheck, normal/preview builds and guards passed. Dev/compiled/hosted browser controls, failure recovery, multi-grader/date payload, reset and 1280/375/320px layout passed with zero external requests/page errors. Live mock preview HTTP 200 rechecked during this turn. New head CI must be verified after push.

PR #20 is conflict-free against main `e722ef8`; transition from draft to ready-for-review and requests to Anil/Wei-Ju follow this handoff. One teammate approval is still required by main protection; no approval is fabricated. Merge is not performed. Merge would auto-deploy backend code without SQL installation, so reviewers must agree rollout sequencing and handle the missing backend pre-PR/hosted acceptance report. Remaining full-task gates are unchanged: real Builder/shared transaction, agreed API contract, reviewed migration/deploy, hosted reload and student/TA visibility/access checks.

## Earlier 2026-10-12 — Draft visual-review snapshot

User requested publishing a PR with a reviewable UI preview. Added source-controlled mock-only HTML/component/state/tests and desktop/mobile/save-failure PNG evidence; the actual panel is reused, not duplicated. Scoped Vite multi-page build + PR-only Pages flag + artifact guard include the demo/synthetic captures in reviewer builds and exclude them from normal production. No API/database/storage calls or persistent mock data.

Rechecked Figma `10:149` with the mandatory skill and actual screenshot: task-scoped functional adaptation, not pixel-perfect. Comparison, Inter fallback, extra functional guidance, omitted out-of-scope controls, and manual preview instructions are documented. Local checks: 89 pytest, 84 Vitest, 29 SQL tests; lint/typecheck; production exclusion/preview inclusion; desktop/375/320px dev/compiled browser interactions; zero external requests/page errors. Draft [PR #20](https://github.com/Ulrixon/VIVA/pull/20) is open. Hosted mock [preview](https://pr-20.viva-dev.pages.dev/previews/exam-settings/) returned 200 and passed the same Chromium interactions with zero external requests/errors; desktop/mobile/failure PNGs all returned 200 with valid image/png data. All four workflows passed on `db69994`: Backend tests `38320478613`, Frontend tests `38320478559`, Database tests `38320478452`, Deploy frontend `38320478855`. Check any newer head's runs before relying on this dated record. This does not complete Builder integration, Anil agreement, reviewed SQL rollout, backend release, or hosted save/reload/permission acceptance.

## Earlier 2026-10-12 — Local implementation before publishing

Implemented locally: controlled `frontend/src/components/ExamSettingsPanel.tsx`, scoped Figma-derived CSS, date/grader/payload helpers, proposed settings API adapter, authenticated FastAPI routes, server-only PostgREST repository, and reviewed local SQL RPC migration. Shared Builder integration and Anil API agreement remain pending by explicit user choice. No feature deployment or hosted migration was performed; no PR/push for this task.

Confirmed local evidence: browser checks at 1280/375/320 px passed without overflow or page errors; due-date and grader interactions worked, unsaved publication did not alter the saved badge, and synthetic save/grader failures retained edits and blocked inappropriate saving. Local Worker started; `/health` returned 200/dev and protected settings returned 401 with absent or synthetic-invalid bearer tokens. Worker packaging dry-run passed (~9.7 MiB modules; no deployment).

Final checks on 2026-10-12: 89 backend pytest tests, 72 frontend Vitest tests, and 29 SQL integration tests passed; frontend lint/typecheck/production build passed. Database `npm ci --ignore-scripts` and `npm test` passed using the locked DEV-only PGlite dependency; the runner's intentional negative assertion returned nonzero in a temporary copy. New workflow YAML parses, grants only `contents: read`, contains no cloud credentials, and uses pinned checkout/setup-node action commits. One existing Starlette/httpx deprecation warning remains. Hosted GitHub CI was not run for this local branch.

The SQL test suite loads the original schema plus migration with synthetic accounts/courses/exams in real PostgreSQL/WASM (PGlite), using a non-superuser BYPASSRLS service role. It checks save/reload, atomic rejection/rollback, optimistic revisions, staff eligibility, unpublished student filtering, TA assignments, and direct browser RPC EXECUTE denial. It is not hosted Supabase acceptance, concurrent multi-session timing, or exact PostgreSQL-15 environment parity. A credential-free path-scoped database test workflow is included; hosted GitHub runs were not triggered/checked.

Remaining acceptance: reviewed/agreed payload and whole-Builder save transaction; actual Builder mounting; reviewed migration applied by database owner; deploy and hosted reload/visibility/grader checks. Existing direct-browser staff metadata RLS is unchanged and is not grading authorization. Task 6.3 / PR #19 remains separate and unmerged as last observed; no upload code is included on this branch.
## Historical 2026-10-13 — Task 4.6 local implementation before PR #21 merged

Branch `feat/role-route-guards` from `origin/main` `a73bffd`; local, uncommitted, no PR.

| Task 4.6 item | Status | Evidence |
| --- | --- | --- |
| Client-side routing | Implemented locally | `react-router` 8.4.0; `BrowserRouter` in `main.tsx`; `/student`, `/instructor`, `/admin` with placeholder pages; `*` redirects to the caller's home |
| Role guard | Implemented locally | `components/RequireRole.tsx`, `lib/roles.ts`; wrong-role URL redirects with `replace`; admin limited to `/admin`; missing role = student, unknown role = sign-out + login notice |
| Automated tests | Passed 2026-10-13 | `npm test` 66 passed (21 new); `tsc -b`, lint, build passed. Guard-breaking check made 6 redirect tests fail |
| Manual acceptance ("open an instructor URL as a student and show the redirect") | **Pending** | Needs a browser run with a seeded student account |
| Unknown-role sign-out | Not automatically tested | Lives in `App.tsx` auth listener; manual check needs an account with an unrecognized `app_metadata.role` |

## Update 2026-10-12 — task 6.3 (PR #19 merged into main on 2026-10-13, `a73bffd`)

The task branch `feat/exam-document-upload` was based on pulled main `e722ef8`, implemented as `66cb928`, hardened as `13968b3`, and pushed. [PR #19](https://github.com/Ulrixon/VIVA/pull/19) was open/unmerged at this snapshot and was mergeable on read-back, with Anil/Rahil review requests. Auth PR #16, login, schema, and automatic CI/CD are on its main base. Older local-only/absent statements are historical.

| Task 6.3 item | Status | Evidence |
| --- | --- | --- |
| Instructor attachment UI | Implemented in PR #19; not mounted | `ExamDocumentUpload.tsx`, client helper/tests; user explicitly chose reusable delivery with Builder integration pending |
| Authenticated PDF route/storage helper | Implemented on task branch | `/exams/{exam_id}/documents`; existing auth dependency, active profile, course instructor enrollment, strict PDF/actual-size checks, private R2 binding, existing attachment table |
| Storage/schema dependency | Read-only verified 2026-10-12 | Standard `viva-dev-reports` exists with managed public domain disabled; hosted `exams`, `exam_documents`, `enrollments` tables exist; no new infrastructure/schema needed |
| Local tests / packaging | Passed | Backend 175; frontend 44; lint/build; lock check; Worker deployment dry-run. One existing Starlette warning; existing Vitest audit advisories (two critical, one moderate) left for separate review |
| Hosted PR CI | Passed on verified head `89eb05e` | [Backend pytest](https://github.com/Ulrixon/VIVA/actions/runs/38314056278), [frontend tests](https://github.com/Ulrixon/VIVA/actions/runs/38314056133), [Pages preview build/deploy](https://github.com/Ulrixon/VIVA/actions/runs/38314056482). Production-only reused tests skipped intentionally; independent frontend tests passed. Recheck after memory-only pushes |
| Pages preview | Published; frontend-only | `https://pr-19.viva-dev.pages.dev` returned 200; Cloudflare commit metadata matched; public legacy anon key/Auth settings verified. Existing login/dashboard only, no mounted upload control or backend PR deployment; preview CORS not enabled |
| Backend Supabase runtime access | Configured and checked | Dedicated project key `viva_dev_api` installed as `SUPABASE_SECRET_KEY` on `viva-dev-api`; built-in Worker Secrets type `secret_text`, not account Secrets Store. Zero-row Data API 200, name/type read-back, health 200/build `9f1f1a5` unchanged; values not recorded anywhere local/Git/chat |
| Python Worker/R2 compatibility | Local verified with synthetic Auth/database | Production local Worker health 200/unauthenticated upload 401; scratch Worker uses production upload/storage code, real local R2 PDF put/get bytes match, reject cases no new objects/fixture rows, confirmed DB failure compensates new object |
| Hosted completion criterion | **Pending** | DB secret is configured, but task upload code/R2 binding are unreleased. No actual Postgres attachment write, hosted fixture/account creation, or cloud PDF upload occurred. Reviewed release + approved saved exam/instructor and Builder integration remain needed |

The user approved reusable delivery before the Builder exists; the final R2/exam-row gate still applies. Validation rejects write nothing. Explicit DB 4xx failures except 408 compensate the new object; transport/5xx/408/unexpected status or success-body outcomes preserve it with 409 for reconciliation. R2/Postgres are not atomic; there is no retry/reconciliation job/quota/antivirus. The key uses service_role privileges (RLS bypass), so active-profile/course-instructor checks stay mandatory. Live mutation was secret-only Worker configuration, not an upload-code release or data/schema change. No Terraform apply, paid-tier change, or PR merge occurred. Human-facing instructions are in `docs/api/exam-document-upload.md`; memory contains only metadata and remains AI-only.

## Historical update 2026-10-11 — Sprint 1 close (superseded by newer updates above)

`origin/main` is at `e722ef8`. Verified 2026-10-11 with `gh` and live requests.

| Item | Status | Evidence |
| --- | --- | --- |
| Merged to `main` | PRs #1, #2, #3, #4, #5, #7, #8, #9, #12, #13, #14, #15, #16 | Merge commits: #1 `19edef2`, #2 `178146f`, #3 `e1ab973`, #4 `7211507` (2026-10-04), #5 `f98f06f`, #7 `8df9909`, #8 `1e0b79b`, #9 `ded6c14`, #12 `1cc3055`, #13 `3894773`, #14 `ec8982a`, #15 `4bc75ed`, #16 `e722ef8` |
| Open PRs | #10 (task 9.2 contract revision), #11 (task 5.3 ARC client), #17 (task 4.1 signup) | Review required on all three; CI passed on each current head (`16ae24b`, `35c003a`, `18f7914`) |
| Deployed backend | `viva-dev-api` version `9f1f1a5` | Backend deploy run for `e722ef8` succeeded; live `/health` returned `{"status":"ok","version":"9f1f1a5"}` |
| Deployed frontend | `viva-dev.pages.dev` | Deploy frontend run for `e722ef8` succeeded; site returned 200 |
| Not in code | Upload endpoints, transcription, AI grading, Canvas export | No implementation on `main` |

## Historical update 2026-10-10 — superseded by current task snapshot

`origin/main` was at `ec8982a`. Now on `main` (merged since the October 1 snapshot): Terraform/cloud infrastructure (PR #4, `7211507`); SQL schema `database/viva_schema.sql` and `docs/Roles and Permissions.pdf` (PR #7, `8df9909`); backend deploy-on-merge workflow, task 1.7 (PR #8, `1e0b79b`); pytest workflow for PRs, task 1.6 (PR #9, `ded6c14`); frontend test/deploy pipeline and deploy-script updates (PRs #12–#14, `1cc3055`, `3894773`, `ec8982a`). Workflows on `main`: backend-deploy, backend-tests, deploy-frontend, frontend-tests, terraform-validation. Rows below that say the schema is absent, CI is absent, or PR #4 is open predate these merges. Whether the hosted runs of these workflows succeeded was not checked.

| Item | Status | Evidence |
| --- | --- | --- |
| Backend auth dependencies (task 4.5) | Merged 2026-10-11 via [PR #16](https://github.com/Ulrixon/VIVA/pull/16) as `e722ef8`; backend deploy run succeeded | `backend/src/auth.py` (`current_user`, `require_account_role`), design in `docs/superpowers/specs/2026-10-10-auth-middleware-design.md`. 2026-10-10: `uv run pytest -v` passed 30 tests (28 auth tests). Local `pywrangler dev` with a temporary, uncommitted route: no token gave 401, a fake bearer token gave 401 via the real Supabase call, `/health` gave 200. No route uses the dependencies yet. Step 3 (course role) and step 4 (assignment/ownership) of the spec's request check are not implemented. |

## Historical overall status (2026-10-10)

**Phase: Sprint 1 foundations; infrastructure (PR #4), SQL schema (PR #7), backend deploy-on-merge (PR #8), pytest on PRs (PR #9), and frontend pipeline (PRs #12–#14) merged into `main` (`ec8982a` on 2026-10-10); backend auth dependencies (task 4.5) implemented locally on `feat/auth-middleware`.**

The executable application code is the frontend shell and FastAPI health scaffold. Feature API, database integration, and transcription remain unimplemented. All feature statuses below are based on source and checks, not future-tense statements in the PDFs.

## Historical artifact status (2026-10-10 and earlier)

| Artifact | Status | Evidence |
| --- | --- | --- |
| Product proposal | Complete draft | `docs/Capstone Project Proposal.pdf` |
| Architecture/resource design | Complete draft with unresolved inconsistencies | `docs/VIVA_Design_doc.pdf` |
| Architecture diagram | Draft | Design document Figure 1; caption is still “Enter Caption” |
| API/data-flow sequence diagrams | Draft | Design document Figures 2–7 |
| UI workflow and mockups | Draft | Design document Figures 8–12 |
| Root project overview | Current | `README.md` summarizes the product, planned MVP and architecture, repository structure, and infrastructure status |
| Repository ignore rules | Prepared for planned stack | `.gitignore` covers Python, Node/Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest/Playwright, local secrets, and runtime media/data |
| Frontend app shell (Sprint 1 task 1.2) | Implemented, verified, and merged into `main` via [PR #2](https://github.com/Ulrixon/VIVA/pull/2) on 2026-09-29 (`178146f`) | React 19.3 + Vite 8.3 + TypeScript 6.0 + Tailwind 4.3 (`@tailwindcss/vite`), oxlint, static `src/components/AppShell.tsx`. Verified 2026-09-29: `npm run lint` and `npm run build` exit 0; built CSS contains Tailwind v4.3.3 output; a fresh clone of the branch ran `npm ci` + `npm run dev` (HTTP 200) and rendered the shell in a browser at 1280px and 375px with no console errors or horizontal overflow. |
| Backend API (Sprint 1 task 1.3) | Merged through PR #5 and manually deployed | `main` merge `f98f06f` includes FastAPI health source, pytest, Wrangler, and deployment/check scripts. On 2026-10-01, live `/health` returned 200 with `{"status":"ok","version":"2e842aa"}`; unknown route returned JSON 404. Two unit tests passed again with Python 3.13.5. No feature routes or database integration yet. |
| Background worker folder | Scaffold only, on `main` via PR #1 | `worker/README.md`; no handler or queue binding |
| Database schema/migrations | Not present | No SQL or migration files |
| R2/Pages/Queue/Workers configuration | Foundation provisioned; Pages/API manually deployed; PR #4 under review | The October 1 plan initially proposed disabling the API endpoint/logs. Scoped `ignore_changes` leaves API subdomain/observability to Wrangler; repeat plan reported no changes. Transcription record is undeployed and both Queues have zero producers/consumers. |
| Supabase project management | Imported on separate branch | Existing `VIVA` project in `us-east-2` is tracked in the feature branch's local Terraform state; a read-only Management API SQL query succeeded on 2026-09-29; no new project was created |
| Dedicated Postgres connection-check login | Created and native connection verified | `viva_native_probe` created through Management API SQL outside Terraform. `psycopg2` authenticated through the IPv4 session pooler on port 5432 with TLS 1.3, returning database `postgres` and the expected user. Password stored outside Git in a mode-0600 file; no application-data grants. |
| Cloudflare budget alerts | Created, verified | $1, $5, and $10 account-wide usage alerts to `cchengshun@vt.edu`; all three read back as enabled on 2026-10-01; informational only |
| Minimum-cost tier audit | Verified snapshot | Supabase organization Free, sole VIVA project Nano, no project add-ons; Cloudflare subscription API returned only $0-base R2 and no Workers Paid subscription; Queues had zero producers/consumers on 2026-09-25 |
| Pull request template | On `main` | `.github/pull_request_template.md`, merged via PR #1 on 2026-09-29 |
| `main` branch protection | Live and verified on 2026-09-29 | GitHub API returned one approval, stale-review dismissal, last-push approval, admin enforcement, and no force pushes/deletion; direct push rejected with `GH006` |
| Repository-scaffold PR | Merged 2026-09-29 | [PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged as `19edef2` |
| Frontend-scaffold PR | Merged 2026-09-29 | [PR #2](https://github.com/Ulrixon/VIVA/pull/2) merged as `178146f` |
| Upload API contract (task 9.2) | Proposed design merged into `main`; not implemented | `docs/api/upload-contract.md`; [PR #3](https://github.com/Ulrixon/VIVA/pull/3) merged as `e1ab973`, verified by fetching `origin/main` on 2026-09-30. Revised 2026-10-07 and 2026-10-10 in [PR #10](https://github.com/Ulrixon/VIVA/pull/10) (open): `POST /UploadUrl` and `POST /CompleteUpload`, Roles-document auth, schema ID types, resubmission before deadline (re-checked at completion); A1–A3 removed. Open: C1, C2, G1, R1, V1, V2, cleanup-job owner |
| Cloud-services PR | Merged (2026-10-10) | [PR #4](https://github.com/Ulrixon/VIVA/pull/4), `feat/cloud-infra` → `main`, merged as `7211507`; October 1 update included backend PR #5 and verified manual hosting. Deploy workflows landed later (see CI/CD row) |
| Authentication integration | Partial | 2026-10-11: login page merged (PR #15, task 4.4). Backend auth dependencies (task 4.5) merged via PR #16 as `e722ef8` and deployed; no route uses them yet. Signup with vt.edu email and passcode (task 4.1) implemented and checked locally on `feat/signup-passcode`; PR #17 open, not merged. Hosted passcode email blocked on custom SMTP. |
| Transcription integration | Not present | No worker or AssemblyAI client |
| AI grading integration/citation checker | Not present | No implementation, prompt, schema, or tests |
| Canvas export | Not present | No export module or example fixture |
| Automated tests | Backend pytest on `main`; pytest runs on PRs via PR #9 (`ded6c14`) | `backend/tests/test_health.py`: two tests passed again on 2026-10-01 outside the restricted sandbox; Vitest is Sprint 1 task 1.8 (Anil); pytest CI (task 1.6, Rahil) merged via PR #9. Hosted run results not checked |
| Terraform configuration CI | On `main` via PR #4 (`7211507`); clean-checkout checks passed locally on 2026-10-01 | `.github/workflows/terraform-validation.yml`: Terraform 1.16.4 formatting, backend-disabled readonly init, and validation; no cloud credentials/state/plan/apply. Inspect live PR checks for GitHub-run results. |
| Application test/deployment CI/CD | On `main` as of 2026-10-10 (workflows exist; hosted run results not checked) | Backend pytest on PRs via PR #9 (`ded6c14`); backend deploy-on-merge via PR #8 (`1e0b79b`); frontend-tests and deploy-frontend workflows via PRs #12–#14. No CI or deploy success is claimed here |
| Application deployment | Pages shell and API health scaffold manually deployed | On 2026-10-01 Pages production returned 200 and API `/health` returned 200 with `2e842aa`. Transcription handler remains undeployed. As of 2026-10-10, Actions deploy workflows exist on `main` (PRs #8, #12–#14); their hosted run results were not checked. |
| AI memory bank | Current for this snapshot | `memory-bank/` is AI-only continuity context; `AGENTS.md` instructs future AI sessions to maintain it |

## Historical feature status (not current task verification)

| Capability | Designed | Implemented | Verified |
| --- | :---: | :---: | :---: |
| Role-based login | Yes | No | No |
| Exam/rubric creation | Yes | No | No |
| Student recording/report submission | Yes | No | No |
| Direct-to-R2 upload | Yes | No | No |
| Queued transcription and diarization | Yes | No | No |
| Timestamped transcript storage | Yes | No | No |
| Evidence-linked AI suggestions | Yes | No | No |
| Citation validation | Yes | No | No |
| Voice and keyboard grading | Yes | No | No |
| Human score approval/override | Yes | No | No |
| Audit trail | Yes | No | No |
| Student evidence-linked feedback | Yes | No | No |
| Class analytics | Yes | No | No |
| Canvas CSV export | Yes | No | No |

## Historical documentation gaps (recheck before relying)

- FastAPI is specified in most sections, while Section 4.1 and Figure 1 specify Flask.
- The design PDFs define no backend upload-completion endpoint; Figure 4's `POST /UploadVideo` is the browser-to-R2 upload. The Roles document names completion `POST /CompleteUpload`, which the team adopted for task 9.2 on 2026-10-07. The Roles document still shows the GET method for `/UploadUrl`; the team chose `POST`.
- The ARC LLM model is explicitly marked “to confirm.”
- The architecture figure has a placeholder caption and a broken `Figure ??` reference.
- The exact development laptops and recording setup are placeholders.
- Admin appears in the architecture diagram but is absent from the documented three-role authorization model.
- The department chair is a persona, but no role or permission set is defined.
- The line between MVP AI suggestions and stretch-goal auto grading is ambiguous.
- No acceptance metrics, data-retention policy, API schemas, database constraints, or failure-state UX are specified.

## Infrastructure setup status at snapshot

- Earlier infrastructure work is pushed on `feat/cloud-infra`. The user initially requested all tracked Terraform files remain there, then selected `main` as the eventual PR destination. On 2026-09-30, the user explicitly requested opening the cloud-services PR now and teammate reviews, superseding the earlier PR-opening gate but not the unfinished task criteria.
- The user selected GitHub Actions Direct Upload for Pages and supplied exact Cloudflare account and Supabase organization identifiers.
- Terraform 1.16.4 previously created seven Cloudflare resources and imported the existing Supabase project. On 2026-09-29, a refresh-only plan authenticated both providers and reported only API-normalized state values; a normal `plan -detailed-exitcode` returned 0 with no proposed changes. No apply was run. The local state and `.env` are Git-ignored; do not delete or commit them.
- The 2026-09-25 audit found Supabase Free/Nano and no add-ons, only a $0-base R2 Cloudflare subscription, no Workers Paid subscription, zero Pages deployments at that time, and zero Queue producers/consumers. Pages gained one frontend-shell deployment on 2026-09-29. Both R2 buckets use Standard storage and remain private. This is a dated snapshot, not a future cost guarantee.
- Cloudflare account-wide $1, $5, and $10 budget alerts to `cchengshun@vt.edu` were verified on 2026-09-25; they notify but do not cap spending. The disabled-by-default Queue consumer is configured for future maximum concurrency of one.
- GitHub `main` protection was configured and read back on 2026-09-29. A direct push of a content-identical empty commit failed with `GH006: Protected branch update failed` and “Changes must be made through a pull request.” Remote `main` remained at `215e22b`.
- The repository scaffold from `chore/repository-foundation` was merged into `main` via PR #1 on 2026-09-29. That PR removed the old tracked Terraform scaffold from `main`, while `feat/cloud-infra` retains all Terraform files and local ignored state remains untouched.
- The frontend shell was merged into `main` via PR #2 on 2026-09-29; current `origin/main` was then merged into `feat/cloud-infra`, preserving Terraform.
- After `npm ci`, `npm run lint` and `npm run build` passed, Wrangler 4 manually deployed the `main` frontend artifact to Pages production. Cloudflare API reported successful deployment `ea9d3d88-4508-43a4-ab69-b6c417c57f11` for main commit `178146fc1e6cc8861383166c59d3564502944343`. The deployment and production URLs returned HTTP 200, and the live JS included the expected app-shell text.
- On 2026-09-29, Management API SQL as `postgres` created connection-check role `viva_native_probe` with no elevated role/database powers or application-data grants, a one-connection limit, and default read-only transactions. A native `psycopg2` session-pooler connection succeeded over TLS 1.3 and returned database `postgres` and current user `viva_native_probe`; repeat runs reused the role/password without rotation. A post-change Terraform plan exited 0 with no changes. Direct IPv6 was unreachable from this workspace. Server-certificate verification was not enabled because the project CA certificate was not supplied, and server-side SSL enforcement was off; neither setting was changed.
- On 2026-09-30, Terraform `validate` and `fmt -check -recursive` passed; Node syntax checks passed for both infrastructure helpers and Python compilation passed for the database-probe script. Validation initially failed because provider plugins could not start within the restricted sandbox; rerunning outside that restriction succeeded. No apply, database-role mutation, or application deployment was run for PR preparation.
- On 2026-09-30, latest `main` (`e1ab973`, including merged upload-contract PR #3) was merged into `feat/cloud-infra` as `9ebc092`. Documentation conflicts retained both the cloud evidence and the reviewed upload-contract context. [PR #4](https://github.com/Ulrixon/VIVA/pull/4) opened to `main`; GitHub read-back confirmed it is non-draft, open, conflict-free (`MERGEABLE`), and has all three teammate review requests. It was not merged.
- On 2026-10-01, backend [PR #5](https://github.com/Ulrixon/VIVA/pull/5) was merged into `main` as `f98f06f`. The user requested syncing those backend changes into PR #4 and documenting manual cloud deployment. Live checks confirmed Pages/API responses, healthy Supabase, the existing native database login, private R2/anonymous 401, idle Queues, and enabled alerts. Terraform originally proposed resetting API routing/logs; after excluding only Wrangler-owned `subdomain`/`observability` on the API record, a normal plan reported no changes and validation/format checks passed. No live apply, deployment, or DB-role change was run for this update.
- Later on 2026-10-01, the user requested Terraform validation CI in the same PR. The workflow uses SHA-pinned actions, Terraform 1.16.4, read-only repository permissions, relevant PR/main path filters, a timeout, and canceled superseded runs. A clean temporary checkout initialized the locked Cloudflare 5.24.0 and Supabase 1.11.0 providers without cloud credentials or state, and formatting/validation passed. Workflow syntax/security review passed. No plan/apply, deployment, state migration, secret setup, or branch-protection change was performed.

## Historical infrastructure job gates (September requirements, October 1 evidence)

| Job | Current evidence | Gate status |
| --- | --- | --- |
| Hosted Supabase/Postgres connection | On 2026-10-01 project was healthy; the existing `viva_native_probe` authenticated using native PostgreSQL over TLS 1.3 through the IPv4 session pooler and returned database `postgres` and expected user. | Verified for native client via pooler |
| Pages and Workers before GitHub Actions | Pages shell and reviewed API health scaffold are manually deployed. October 1 checks returned Pages 200, API health 200 with `2e842aa`, and unknown-route JSON 404. Transcription is undeployed; no Actions deploy jobs exist. | Hosting verified; endpoint-used-by-deploy-jobs clause still incomplete |
| Terraform provider access | Both Cloudflare and Supabase resources refreshed; normal Terraform plan exited 0 with no changes. No tokens were printed. | Verified |
| Private Cloudflare R2 | `viva-dev-recordings` is Standard/private; managed public URL disabled; no custom domains; anonymous GET to its disabled `r2.dev` URL returned HTTP 401. | Verified |

The user authorized PR #4 before every completion criterion passes, then requested the latest backend merge/manual-deployment status update and Terraform validation CI on 2026-10-01. The deployed API is reviewed task-1.3 code, not a fabricated infra placeholder. Do not claim every Worker or all four jobs are complete: transcription is undeployed and GitHub Actions deployment workflows are absent. Validation CI does not close that gap. The PR update does not authorize merging or new cloud deployments. Cloudflare alerts are notifications, not a cost cap.

## AI memory update rule

This file is for AI-session continuity, not human-facing reporting. Move an item to **Implemented** only when corresponding source/configuration exists. Mark it **Verified** only after an appropriate test, local run, or deployed check succeeds; record evidence and date. Recheck Git and live services before relying on an older snapshot.

## 2026-11-09 — Student submission control/instruction fix

- Implemented on separate `fix/student-submission-guidance` from main `4712d9b`: visible choose/replace buttons and selected filenames, numbered video/PDF/upload/review steps and specific disabled-submit guidance. Actual validation, retries, receipt persistence and demo/backend boundary preserved.
- Verified: **2,024 frontend tests / 79 files**, 25 focused upload-view cases, clean lint/TypeScript/production and all-six-preview builds; **11 actual compiled-browser groups plus 3 final capture checks** with synthetic Auth/API/media, native file choosers and synthetic-device capture, 375/320 layouts, validation retention, recovery disclosure and both recording-mode demo submissions. Before/after captures are in `docs/previews/student-submission-guidance/`.
- User explicitly requested fix PR and screenshot comparison. Publication/current-head CI checkpoint: [student-submission-guidance.md](student-submission-guidance.md). No real student/cloud/SQL/secret write or backend deployment performed. Task 11.5 is independently published in PR #59.

## 2026-11-30 — Capstone talk

Reviewed and revised all 11 slides in `VIVA_Capstone_Talk.pptx`. The seven main slides have 8:30 of PowerPoint timings. The four Q&A slides are hidden. A normal export produced seven pages, and an export including hidden slides produced eleven.

## 2026-11-30 — Final-presentation structure

Rendered and reviewed the revised `VIVA_Capstone_Talk.pptx`. The standard show and export contain nine slides with 8:30 of PowerPoint timings. Four hidden Q&A slides bring the full deck to thirteen. The main deck includes a sample from the current Exam Builder and a walkthrough of the grader and student views.

## 2026-11-30 — Dev R2 per-question uploads

Applied the recordings-bucket header from main to the live dev bucket. The preflight from the dev Pages site for PUT with Content-Type and If-None-Match changed from 403 to 204. Whole-exam video PUT, recording GET with Range, and report PUT preflights also returned 204. This check covered browser permission, not a new exam submission.

## 2026-11-30 — Final talk opening

Updated the opening and removed the lessons slide and its script. Verified eight visible slides timed to 7:35 and four hidden Q&A slides. Checked the new slide rendering and the presentation package.

## 2026-12-02 — Final presentation diagrams and dev-site demo

Rendered the 12-slide deck with the new diagrams and cropped development-site screenshots. Verified eight timed slides and four hidden Q&A slides. Narration is budgeted at 7:40, the separate video at 2:00, and the close at 9:40. Read-only browser checks showed a saved student receipt, the approved instructor rubric and a transcript jump to the selected student passage.

</details>
