# Decisions and Open Questions

## Current decisions and remaining questions at 2026-12-10

- **Roles.** Supabase account roles are student, instructor and admin. TA access comes from course enrollment plus the relevant grading assignment. The student, TA and instructor expo links use synthetic demo accounts. [Role implementation](../frontend/src/lib/roles.ts) · [Demo sign-in](tasks/expo-demo-login.md)
- **Evidence and release.** Suggested scores cite existing transcript segments from the same submission. Graders choose the score, comment and any student-facing interval. Instructor approval locks the grades and makes approved feedback and grade export available. [Citation contract](../docs/api/criterion-evidence-boundary.md) · [Approval contract](../docs/api/grade-approval-contract.md)
- **Recording timeline.** Per-question uploads retain the individual recordings. The transcriber produces combined playback so evidence uses a single timeline. [Question-video decision](tasks/assigned-exam-question-videos.md)
- **Summary generation.** PR #119 requires a completed set of criterion scores before generating a draft. The current total appears in the editable text. The contract records the open alternatives. [Draft-summary contract](../docs/api/draft-summary-contract.md)
- **Open work.** Chair comparison still needs a role and cross-section data authorization. Second-grader assignment still lacks a management screen. A real Canvas-course import, the latest deployed worker revision and the installed database sections require separate evidence. [Chair comparison](../docs/frontend/chair-section-comparison.md) · [Double grading](../docs/api/double-grading-contract.md) · [Canvas CSV](../docs/api/canvas-gradebook-csv.md)

The [December handoff](tasks/2026-12-10-project-handoff.md) records the checks and reasons for this cross-project update. Put later task-specific decisions and verification in the relevant [task note](tasks/).

<details>
<summary>Earlier branch, deployment and local-session records through December 2, 2026</summary>

New task-specific decisions and open questions belong in separate [task notes](tasks/), with dates and reasons. Find relevant notes with `rg --files memory-bank/tasks`. Shared decisions and earlier histories below remain available for reference.

On 2026-11-21, grader corrections retained the effective speaker on each segment so the transcript UI and grading worker consume the same label. [Speaker data contract decision](tasks/grader-speaker-corrections.md)

On 2026-11-22, the question-video design kept originals linked to their questions and used one combined video for both grading and transcription so timestamps agree across services. [Submission media contract](tasks/assigned-exam-question-videos.md)

## 2026-11-11 — Reports linked to the active submission (upload contract C2), decided by Anil Kommineni

Decision (schema owner): PDF reports are stored in `viva-dev-reports` (already the bucket `/UploadUrl` signs for `kind: report`) and linked to the student's active submission through `submissions.report_r2_key`, with new column `submissions.report_uploaded_at`. Schema section 25 `viva_report_attach`. Rules: video first (`409 submission_required` at `/UploadUrl` and `/CompleteUpload`); one report per submission, a newer one replaces the key (old object stays in R2, retention R1 still open); a newer video starts without a report (frontend already re-uploads it); refused after grade approval (`409 grades_locked`); status unchanged. Reasons: every `submissions` row needs a `video_r2_key`, and the frontend uploads videos before the report, so no separate report table is needed. Resolves C2.

## 2026-11-15 — Use shared dev services for this computer's local UI setup

Decision: the user explicitly selected the existing dev API/Supabase services instead of a separate local Supabase database. Run the frontend on localhost:5173 with the committed public configuration; private backend secrets and local WhisperX models are not required for this UI workflow. Reason: this is the documented lightweight team-development option. Authenticated operations continue to use the shared dev environment; the frontend's existing mock submission behavior is unchanged.

Implementation choice: keep Node 24, uv and Python 3.13 in ignored repo-local tool/cache directories because this Mac's default Node 21 does not satisfy the repo's minimum. Provide a launcher and human README instructions, without changing global shell profiles or replacing system tools. Local tests need no hosted credentials. Backend-local feature development still requires privately supplied `.dev.vars` settings, and the local public health/auth checks do not establish full hosted acceptance.


## 2026-11-09 — Preserve main’s transcript ownership while resolving PR #59

Confirmed from source/main `2e6249c`: PR #60 now implements the previously missing transcript read and speaker-swap UI. Narrow task 11.5’s unreleased `/SubmissionWorkspace` to grader-only rubric/context rather than retaining duplicate transcript queries or two independently cached transcript models. Use main’s existing `SubmissionTranscriptPanel`/client exactly once inside the split layout, preserving timestamp seeking and desired-state speaker corrections. This supersedes the earlier same-date "no public transcript read" and direct segment-paging implementation decisions below.

Keep rubric authorization stronger than owning-student video/transcript access through existing section-18 SQL helpers. Keep API objects/player loader stable across criterion changes, reloads and swaps; terminal transcript access changes invalidate the shared workspace. Preserve incoming schema/runtime prerequisites without running SQL, deployment or secret provisioning. Actual hosted completion still needs the new rubric endpoint deployed and main’s transcript functions/runtime present, followed by real authorized instructor/TA checks. Synthetic tests and a mergeable PR are review evidence, not hosted acceptance or merge permission.

Publication decision (2026-11-09): publish task 11.5 as open/non-draft PR #59 with the verified synthetic screenshots, following the user's explicit request. Backend deployment/pre-PR live report and actual hosted acceptance remain pending; publishing source for review does not mark those gates complete or authorize a merge.

## 2026-11-09 — Task 11.5 workspace read and ownership boundary

Implementation decisions (verified against main `4712d9b`, not a claim of hosted rollout or teammate sign-off):

- Add supplemental grader-only `GET /SubmissionWorkspace` instead of widening instructor-only exam content access or overloading signed media refresh. Reason: the existing IndividualSubmission contract excludes rubric/transcript, owning students may call it, and no public transcript read exists. Reuse existing service-role-only submission/staff SQL helpers and saved-rubric shape; no new migration or secrets.
- Consume stored mapped `student`/`examiner`/`unknown` roles without frontend diarization/provider inference. Reason: WhisperX/pyannote processing and speaker correction already live behind the backend; labels describe recorded voices, not app account roles. Check transcript metadata again after paging to reject concurrent mapping changes; reads remain a composition rather than a new transactional snapshot RPC.
- Keep one selected-criterion state and context with existing player time/seek methods. Keep player loader identity independent of selection and transcript refresh. Scoring, persistence, AI generation, live synchronization and evidence seeking remain their owning tasks.
- Figma grading illustration was accessible; preserve its split hierarchy while retaining current app shell/report features. Responsive and failure states use existing conventions because no such frames are supplied.

Open release dependency: deploy the new backend read route with the frontend, then verify actual hosted rubric/transcript completeness, instructor/TA authorization and R2 viewing-link recovery. Local synthetic browser/backend tests do not resolve hosted pipeline or schema/runtime state. No external coordination messages, deployment or data changes were performed.

## 2026-11-07 — Transcription trigger (10.1): status polling, signed off

Decision: the 10.1 trigger is the CS Launch worker polling `POST /internal/transcription/next`, not a Cloudflare Queue. Signed off 2026-11-07 by Rahil Desai (10.1 owner); built in PR #49, approved and merged by Anil Kommineni 2026-11-06, running on CS Launch since. Reasons: the 2026-11-05 entry below (Workers Free keeps Queue messages 24 hours; pull consumers delete messages at `max_retries`; no Workers Paid). Resolves the 2026-11-05 polling-vs-Queue question and the 2026-11-04 trigger and sync-vs-async questions. The Sprint 3 sheet still names a Queue for 10.1.

## 2026-11-07 — `viva_transcript_save` returns boolean (branch `fix/transcript-save-returns`)

`true` = saved now, `false` = already saved. Reason: PostgREST answers a void function with a bodyless 204, which httpx on Python Workers cannot read (2026-11-06 entry below). The schema drops the function first because Postgres cannot change a return type in place. Resolves that entry's open item.

## 2026-11-06 — Check R2 objects with a one-byte ranged GET, not HEAD

Decision (user asked me to fix it): `head_object` uses a presigned GET with `Range: bytes=0-0` and reads `Content-Range`. Reason: httpx on Python Workers raises `'JsNull' object has no attribute 'getReader'` on any reply without a body (HEAD, 204), seen on hosted and reproduced locally. The `RECORDINGS_BUCKET` binding's `head()` was the alternative; not chosen because local `pywrangler dev` uses emulated R2 while presigned uploads reach real R2, so local completions would always see the object as missing. Open: other httpx calls that can get a 204 (`viva_transcript_save`; fixed 2026-11-07, entry above).

## 2026-11-06 — Transcription retries and speaker mapping (tasks 10.4, 10.5), decided by Anil Kommineni

- 3 attempts per recording. A failed attempt returns to `uploaded` right away. The third failure sets `error` with a fixed message per reason code (`no_speech`, `bad_transcript`, `download_failed`, `transcriber_failed`); worker or provider text is never stored. Resolves the PR #49 open decision "what a submission shows after 3 failed claims": `error`, not `uploaded`.
- Claims set `transcribing` with a 2-hour lease (`transcripts.claimed_at`). A dead worker's job is claimed again after the lease, or given up at 3 attempts. Reason: without a lease, a crashed job would be stuck in `transcribing` forever.
- After a transcript is saved, replays change nothing (first result wins), because grading may cite segments. A late result after `error` is still saved.
- Speakers: most speech time = student, next = examiner, others unknown. Evidence: 10/10 of the 10.6 mock logs (first speaker = examiner held 9/10). The ARC LLM labelling from 10.6 was not used, because it needs a network call from the database path. Graders correct mistakes with `POST /SwapSpeakers`, which takes the wanted state, not a toggle.
- Swap permission = scoring permission (instructor, or assigned TA); locked after approval.
- Open: who may re-run a transcription after `error` (interim: nobody through the API).

## 2026-11-06 — One main grader per submission (option A), decided by Anil Kommineni

The first grader to save a main score becomes the submission's main grader. Other graders cannot save main scores (409 `graded_by_another_grader`); an instructor may take over, and the claim then moves, audited as `grading.taken_over`. Second graders never claim. The export counts only the main grader. Reason: `POST /SubmitScore` lets an instructor and a TA both score the same submission, which made the export ambiguous. Rejected alternatives: the instructor's score wins at export (mixed results); the instructor overwrites the TA's row (loses who scored); assigning every main grader in advance (extra instructor work). Dependency: Rahil Desai reviews the contract addition and implements the route.
Also confirmed by Anil (2026-11-06): only the active submission of an actively rostered student can be scored; older (replaced) attempts and removed students get 403. Rescoring the active submission stays allowed until approval. Reason: the export and class list use only the active submission, so scores on a replaced attempt would never count.

## 2026-11-06 — Grade export rules (task 15.2), confirmed by Anil Kommineni

1. Approved means both levels: the exam needs a `grade_approvals` row and the submission needs status `approved` (active submission, actively rostered student). Reason: the schema says approval enables the export, and the demo checks that unapproved grades are left out.
2. Final score = sum of `criterion_scores.points` on the exam's criteria from graders not marked `is_second_grader` in `submission_graders`. Second graders are never exported. Reason: there is one score row per grader per criterion. Dependency: Rahil's `POST /SubmitScore` (12.1) must keep this model.
3. Incomplete grades (missing or duplicate final scores, or no rubric) stop the whole export with 409 `grades_incomplete`. Reason: a partial total in Canvas looks real.
4. The exported comment is `submissions.final_comment`, written to a separate `format=comments` CSV, because Canvas CSV import cannot import comments. Per-criterion comments are not exported.
- Only course instructors may export; TAs cannot.
- Open: VT `SIS Login ID` is assumed to be the PID (email local part). Not verified against a real VT Canvas export.

## 2026-11-04 — Task 14.2: rules first, AI fallback later

Decision (user, 2026-11-04): parse grading commands with deterministic rules that accept many phrasings ("give her 4", "she gets a 4"); send only unknown commands to an AI interpreter; keep VT ARC as that interpreter for when the backend moves to CS Launch. Reason: score changes need predictable results and a confirmation step; web research found grammar-first with LLM fallback is the common practice. Also decided: commands apply to the selected criterion only; number words and speech homophones are supported; the grader corrects a misheard command by editing its text, which is re-parsed, rather than editing the proposal.

- The AI interpreter must be a backend endpoint, never called from the browser (ARC keys are personal). Provider failures map to `unavailable`; the UI says only that AI interpretation is unavailable, without naming ARC, VPN or HTTP codes, and offers no retry.
- Open: who builds the backend interpreter endpoint, and when. Interim: off (`null`).
- Open: whether the 14.3 panel gets a comment proposal; the demo uses its own sample review for comments.

## 2026-11-04 — Submission reads (task 11.2; contract says 11.1), decided by Anil Kommineni

1. "Assigned" TA = listed in `exam_graders` for the exam, with course role `ta` checked on each call; `submission_graders` is for later grading routes.
2. Work of students removed from the roster is hidden from everyone, staff and student alike. Students can read their own earlier attempts.
3. Class list pages hold 100 rows; view links are created only when one submission is opened, and last 15 minutes.
4. Roster-first class list (option C): one SQL read returns every actively rostered student with their submission or null, plus whole-exam counts. Pending invites are counted, never listed. `GET /StudentList` stays instructor-only and unchanged; the review page no longer calls it. Reason: one consistent read, no join by email in the browser, and TAs never see invitee emails.

## 2026-11-05 — Transcription trigger: status polling (proposed, PR #49)

Proposed 2026-11-05 by Rahil Desai; signed off 2026-11-07 (entry above).
- Proposal: a CS Launch worker polls the API, and the claim RPC uses `submissions.status = 'uploaded'` and `transcripts.attempts < 3` as the queue.
- Reasons (Cloudflare docs, read 2026-11-05):
  - On Workers Free, Queue messages are kept 24 hours, and this cannot be configured.
  - A pull-consumer message that reaches `max_retries` is deleted permanently, and the pull-consumer docs don't mention DLQs.
  - A synchronous `POST /transcribe` can't fit within ingress or Queue time limits.
  - VIVA had no Workers Paid subscription in the 2026-09-25 audit.
- This supersedes the 2026-11-04 interim answers for the 10.1 trigger and sync vs async, if the team agrees.

Implementation choices (PR #49):
- The worker holds only a shared secret. The API validates the posted utterances with `to_segments` and owns all database writes.
- `next` checks recording signing before claiming, so an outage doesn't use up attempts.
- The worker sleeps after any job that wasn't stored, and retries a result post 3 times on a network error or 5xx.
- Models load before polling; a load failure exits the pod.

Open:
- Resolved 2026-11-07: polling (entry above). Was: polling vs a Queue on Workers Paid vs a Queue on Free with a sweeper.
- Open decision: what a submission shows after 3 failed claims (10.4, Anil). Interim: it stays `uploaded` with `attempts = 3`, and the recording is kept.
- Open decision: who may re-run a transcription. Interim: nobody through the API.
- Dependency: `viva_transcription_claim()` and the revised `viva_transcript_save` (PT409 = submission not active; a replay replaces the segments). Needs the schema owner.
- Dependency: `TRANSCRIPTION_WORKER_SECRET` on `viva-dev-api`. Deploying to the shared Worker needs authorization.

## 2026-11-04 — Transcription groundwork (PR #49) and SubmitScore contract

Implementation choices (PR #49, open draft; not team decisions):
- Transcription runs as a separate self-hosted WhisperX service (`services/transcriber/`). The backend sends it a signed recording URL and receives utterances. Reason: PR #46 records the professor's advice to self-host, and ARC has no speech-to-text. The backend side is plain async Python + httpx, so it runs on Cloudflare or CS Launch.
- Segments are saved through a server-only RPC, following the exam RPC pattern. Proposed: `viva_transcript_save(p_submission_id bigint, p_speech_model text, p_full_text text, p_segments jsonb)`, one transaction, sets `ready_for_grading`; PT404 no submission, PT409 already saved. The schema owner has not reviewed it yet.
- The SubmitScore contract uses the implemented API conventions (snake_case, string BIGINT IDs, `{"detail","code"}`). Permissions are copied from `docs/Roles and Permissions.pdf` §4.4: TA = assigned via `submission_graders` or `exam_graders`; instructor = own course (cases 10, 19).

Open:
- Open decision: who builds and hosts the transcription service — reworked 10.2 / 10.6 / shared — interim: built in PR #49, not deployed.
- Resolved 2026-11-07: 10.1 trigger is the poller (entry at top). Was: Cloudflare Queue consumer / poller.
- Resolved 2026-11-07: the worker pulls jobs and posts results (async); the synchronous `POST /transcribe` was removed in PR #49.
- Open decision: backend hosting, Cloudflare vs CS Launch (the Supabase Auth hosting issue raised in team chat 2026-11-02) — interim: unchanged.
- Open decision: SubmitScore — must `accepted` equal suggested points; must `annotated` include a comment; are intervals saved here — interim: no / optional / not here.
- Dependency: `viva_transcript_save` and a SubmitScore RPC — schema owner.
- Dependency: `transcripts.assemblyai_id` and `speech_model DEFAULT 'universal-3-pro'` are AssemblyAI-specific — schema owner.
- Dependency: CS Launch quota, egress (huggingface.co, R2) and node architecture are undocumented on the wiki — verify with a Discovery project probe; an Endeavour GPU project needs CS faculty or staff to create it.

## 2026-11-03 — Self-hosted models instead of third-party AI APIs

Decision (user report of the professor's advice at the latest team meeting; meeting date not recorded): avoid third-party LLM/AI APIs and use self-hosted or VT-hosted models, because this is more secure for student data. The team knows this conflicts with the 2026-10-27 Workers AI decision below.

- **Transcription and diarization:** self-hosted WhisperX replaces AssemblyAI. The plan is to deploy it on CS Launch. Evidence so far is the local CPU evaluation (task 10.6, PR #43, `eval/speaker_labels/`); nothing is deployed and no backend code calls WhisperX.
- **Open:** the grading provider. Workers AI (2026-10-27) is a third-party API under this advice. VT ARC is VT-hosted but returned 403 off the VT network (2026-10-07), so a deployed Worker may not reach it. No replacement is chosen yet.
- **Open:** CS Launch deployment details. Discovery has no GPU (WhisperX on CPU is about 2 min of processing per audio minute); Endeavour has GPUs but needs a faculty-created project. Not yet requested.
- **Later (2026-11-06, from main):** the WhisperX worker now runs on CS Launch Discovery (CPU) via PR #49; see the 2026-11-05 and 2026-11-06 entries above. The "nothing is deployed" line reflects 2026-11-03.

## 2026-11-02 — Follow up after the original player PR merges

Original PR44 merged into main332ae4e while the user-requested instructor overview was being built. Preserve that merged history and use newbranch `feat/task-11-4-instructor-review`/PR45 for the additional work rather than trying to update a closed/mergedPR. Mergecurrentmainnormally; onlynewoverview/report/mock scope appears in the follow-up diff. KeepPR45 reviewrequired and distinguish workingmockbrowserflow from pending realclassbackend/student-to-instructorpersistence.

## 2026-11-02 — Explicit instructor mock overview and all submitted work

User requests roster-wide instructor work review, individual selection and missing-submission visibility, with backend mocked for now. Deliberately select a mock provider at the instructor review composition boundary; do not fall back to samples when a real request fails. Keep real authenticated shared-reader adapters for later integration. All data/media are labelled synthetic and independent of student9.6 local demo receipts. No real grade/submission mutation.

Display not-submitted only after complete valid roster plus active-submission reads; failed/partial/ambiguous responses must error, not infer absence. Join by studentID, reject duplicate/cross-exam/inconsistent rows, and bind work/report to the selected submission. Processing failure after upload remains submitted. Back follows authoritative examID. Mobile cards expose actions without horizontal scrolling.

Per this new explicit scope, shared local samplevideos/PDFgenerator support the authenticated mockflow in normal builds; revise the previous synthetic-media exclusion only for these shared samples. Standalone recovery/fault controls remain PR-only. PDFOpen/Download/Refresh are explicit, same detail endpoint renews video/report, signed storage gets no appBearer/cookies, and timeout locks release even if a loader ignores cancellation. Realclasslist/roster/work endpoints and privateR2 acceptance remain pending.

## 2026-11-02 — Preserve both histories when main advances during task 11.4

Main advanced from `613fcaa` to `ca0f831` while PR #44 was being verified, merging PR #43 (speaker-label evaluation) and PR #34 (Workers AI client). Fetch and merge main normally into `feat/task-11-4-submission-video-player`; resolve only the three memory-bank conflicts by retaining both the player and incoming evaluation/large-file-test histories. No rebase, force push or remote-main merge. The earlier GitHub/base discrepancy was a stale comparison while main advanced, not evidence that source changes could be discarded.

Task 11.4 has 1,737 frontend tests and 24 local browser groups (13 native playback, 9 authenticated-route, 2 mobile). Real hosted `/IndividualSubmission` and R2 acceptance remain pending; local synthetic checks and incoming 9.7/10.6 results must not be reclassified as real exam completion. Preserve the incoming scoped provider/evaluation decisions as dated upstream context; this merge runs no evaluation, changes no secrets and performs no application-data or infrastructure writes.

## 2026-11-02 — Keep the hosted playback demo seekable without changing real storage

ObservedthisPagespreviewreturns200forRange requests and Chromium reportszero seekablerange evenfullybuffered. KeeprealHTTPS/R2playback unchanged and require realR2GETRange/CORS. OnlythePRdemo fetchessmallsyntheticfixtures into cachedBlobs andowns freshobjectURLspermockgrant, revokedonpreviewunmount. Aninvalidsyntheticmedia outcome exercisesnativeerror+boundedreauthorization; actualHTTP403media remainscoveredthroughinterceptedsignedHTTPSURLsintheauthharness. Do notcallBlobdemoURLsrealsignedlinks orclaimlivebackend/R2acceptance.

## 2026-11-02 — Task 11.4 on a separate updated-main branch

Confirmed user request: update main before creating the task11.4 branch, implement Video.js speeds/control/state-preserving viewing-link recovery and prepare currenttime/seek methods. Preserve merged recorder/sidebar work; no remote-main merge, backenddeployment, SQL/key/resource or studentdata mutation is inferred. Use existing GET IndividualSubmission contract for both reads/refreshes, rather than invent a refresh endpoint. Main613fcaa has no implementation and no current openAPI PR supplies it; surface that as a real acceptance dependency rather than mock-success the production reader.

TA is a course role while globalroles remain student/instructor/admin. Keep instructor-sidebar route plus shared signed-in `/grader/submissions` reader and rely on backend course/submission permission checks; do not manufacture globalTA claims or grant API access in frontend. Class-list navigation11.3 remains separate, with manual submissionID entry for now.

Video.js8 React wrapper owns a created child and disposes it on unmount/StrictMode replay; controller cancels all authorization/timer/listener work. Refresh preserves currenttime/rate/play-pause, enforces one automatic recovery per incident and requires explicit retry after failure.401/403 removes source and stopsretries; late metadata/promise/pause callbacks may not revive a failed/replaced source. Keep signedURLs transient, sanitize per-player diagnostics, no global logger changes, bearer only to API and anonymouscrossoriginmedia to storage (requires GETCORS). Pause expiry waits for Play/seek/manualrefresh to limit unused requests.

No-login demo uses local synthetic media/mock viewing grants with real Video.js/native playback, isolated by a sixth PR-only buildflag and artifactguard. This demonstrates frontend behavior without claiming hosted signing/authorization. RealAPI/GETCORS/authorizedinstructor+TA acceptance and team contract agreement remain pending. No full rubric/transcript workspace is added before Sprint4.

## 2026-11-02 — Task 10.6 speaker labels: WhisperX + ARC, no AssemblyAI

- **The user confirmed the public YouTube mock-exam videos may be used** for 10.6 (who approved was not recorded; earlier interim rule was synthetic content only for ARC/AssemblyAI). Ask before extending this to recordings of real testers.
- **AssemblyAI will not be used; the team uses VT ARC.** ARC has no speech-to-text, so the user chose WhisperX (Whisper + pyannote diarization) for transcription and speaker turns, and ARC only to map utterances to Interviewer/Candidate. Reason: keep providers inside VT; the backend is expected to move to CS Launch, where a WhisperX container can be self-hosted (GPU only on Endeavour, which needs a faculty-created project).
- Evaluation choices (Claude's, adjustable): ±0/1/2 s collars because log boundaries are caption-based estimates; diarizer told 2 speakers; ARC temperature 0 × 3 runs; unscored turns lacking an end time.
- Open: Whisper model size for a CPU-only Discovery deployment; whether CS Launch can host the diarization model's Hugging Face download.

## 2026-10-28 — User expands recording to per-question videos, drafts and9.6

Confirmed user requests override the earlier9.5-only/whole-exam-only choice: support both recording modes, camera/mic/output selection, live transcript/typing, explicit temporary Save, all working screen controls,9.6 upload/report/progress/retry/submission and final screenshots in existingPR39. Backend mocking remains the stated scope; implement honest mock confirmation plus an unactivated real adapter, no fabricated cloud Submitted state/endpoint. Merge latestmain6483392 normally into feature to preserve mergedsidebarPR40; no forcepush or featuremerge into main.

Use per-answer native capture/URL/speech owners, one synchronous capture lease and shared save/upload locks. Switching modes/questions preserves stopped takes; changing capture inputs is allowed between takes. Save only through explicit localIndexedDB drafts, scoped to actor/exam/questionlist, and clearly disclose local media retention/deletion. Demo submitted metadata is separately committed before confirmation and reloaded after refresh; neither store holds tokens, signedURLs or Auth state. No media/transcripts/studentdata belong in AI memory.

Live recognition is optional/off by default, uses existing browser recognition with safe fallback and disclosure of browser processing/defaultmic. Native recordedvideo always uses chosen MediaRecorder devices. Do not promise selected speechmic, physical-device verification or provider accuracy from injected test speech events. Stop/cancel cleanup always remains available.

Follow reviewed POST/UploadUrl and POST/CompleteUpload HTTP200 contract despite older GETbacklog text; preserve existing201-only create transport via separatepost200. Real R2PUT uses signedURL/Content-Type only, no appBearer. A completed transfer/verified upload is not final submission; finalizer must be injected from an approved backend contract. Per-question real uploads are rejected pending schema/API agreement; mock supports them visibly. RequirePDF in this UI per9.6 request while noting backendoptionalreport disagreement. No invented final endpoint, backendrollout, R2write, SQL/keys/resources or real account recording is authorized/performed here. SinglePUT retry starts failedfileover; successfulfiles/verification are reused, no multipart-resumeclaim.

## 2026-10-27 — Main-based sidebar fix, account dropdown and comparison evidence

Confirmed user direction: create a new branch from latest main for this fix, keep the instructor sidebar present, move login info to the top right, expose sign-out only through a dropdown, test and open a PR with both original and improved screenshots. Use isolated `fix/persistent-instructor-sidebar` from main `ced14ab`, preserving the unrelated recorder branch/PR #39; do not merge main or bypass review.

Use a sticky240px desktop/64px compact mobile left rail rather than the old below768px header navigation. Keep Student List Upload a separate destination and preserve shared controller/draft/write-lock behavior. Full accessible link names remain despite short mobile labels. Shared account header applies to every authenticated role without changing route authorization. Native details/summary keeps Sign out hidden and unfocusable until opened; Escape/outside dismissal and guarded async sign-out need no new UI dependency.

Verified Supabase Auth SDK behavior: non-ignored logout400 removes local session before returning its error; retain that fail-closed behavior and test login/nav removal, not an impossible in-menu retry on that path. Component supports a safe retry message if an injected sign-out callback rejects while still mounted, but browser tests do not verify that generic fallback. Never expose Auth failure details or persist credentials.

Screenshot comparisons use unchanged main vs. updated build, identical synthetic normal-login/API fixtures and matching viewports/scroll. Publish both originals and improvements in the PR/docs, with explicit synthetic/no-hosted-write limits. Real account sign-in was read-only verification only; no hosted exam/roster/SQL/key/resource mutation is authorized by this UI fix.

## 2026-10-27 — LLM provider: Workers AI

Decision (team discussion, 2026-10-27): VIVA grades with Cloudflare Workers AI (`backend/src/llm/workers_ai.py`, PR #34), not ARC (PR #11). The transcript-approval and Workers Paid questions below stay open. Reopened 2026-11-03: see "Self-hosted models instead of third-party AI APIs".

## 2026-10-25 — Open: LLM provider for grading

- Settled 2026-10-27 (see above). Was: which LLM provider VIVA grades with — ARC, Workers AI, or ARC through a VT-network relay. Context: ARC returned 403 off the VT network on 2026-10-07, so the deployed Worker may not reach it; Workers AI is reached through the Worker's binding. Interim: the Workers AI client exists on `feat/workers-ai-client`; nothing calls either provider in production code.
- Open decision: who approves sending real transcripts to the chosen provider — course instructor, or instructor plus VT privacy office. Interim: synthetic, team-written content only (2026-10-14 rule).
  - Settled 2026-11-18 by Rahil Desai: real transcripts may be sent to ARC; see `tasks/task-13-1-arc-grading-prompt.md`.
- Open decision: Workers Paid — stay within 10,000 Neurons/day, or upgrade with a budget alert. Interim: free allocation only.

## 2026-10-26 —9.5 first, native recording and mock question content

Confirmed user scope:9.5 before9.6/11.4, team Figma visually and functional acceptance criteria, real student login and mocked backend. Actual exam routes retain authenticated eligibility and never fall back to samples; separate explicit signed-in practice needs no resource claim. No instructor-only content endpoint is reused. Use native browser capture/RMS, whole-exam single take, actual File metadata and matching500MiB limit. Re-record discards old selection before new permission, while leaving/hiding clears media/resources; late permission streams must close. Stop supersedes illustrative Pause; no fake report/Submitted controls or unagreed3min budget. Native synthetic-device proof is distinct from physical hardware/hosted submission. Do not preserve any credentials, recordings or student data in memory.

## 2026-10-25 — Task 9.1 R2 upload setup (plan `docs/superpowers/plans/2026-10-25-r2-upload-setup.md`, PR #35)

Implementation rulings:
- CORS for development only. Allowed origins are `https://viva-dev.pages.dev`, `https://*.viva-dev.pages.dev` (PR previews) and `http://localhost:5173`. Only `PUT` is allowed, with header `Content-Type`; `ETag` is exposed; max age is 3600 s. Reason: viewing links are `GET` navigations, and `Content-Length` is set by the browser.
- The rule is on both buckets, per upload contract section 11 (reports are also uploaded directly).
- No second binding for `viva-dev-reports`; `EXAM_DOCUMENTS_BUCKET` already points there, and 9.4 decides whether to reuse or rename it.
- Secret names are `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`; `R2_ACCOUNT_ID` is a public Wrangler var.
- Presigning uses a stdlib SigV4 signer (no boto3) so it runs on Pyodide.

Dependencies: Terraform apply — Cheng-Shun Chuang (sole state holder). On 2026-10-27 the same CORS rule was set on both buckets with Wrangler instead, with his agreement in team chat; his next `apply` writes the same rule. R2 API token with Object Read & Write on both buckets — an account member with token-creation rights.

Fact from R2 docs (observed live 2026-10-27): expired presigned URLs return 403 without CORS headers, so the contract tells clients to treat a failed `PUT` at or after `expiresAt` as expired.


## 2026-10-24 — User-directed instructor navigation

Confirmed: settings should be integrated with New Exam/Edit, while student-list upload opens through the left sidebar. Keep existing settings API's saved-ID requirement: new content is explicitly created first, then the matching settings panel enables automatically. No second picker in the Builder; no change to create payload or claim of an atomic content/settings transaction. Roster course/exam selection belongs only to `/instructor/students`. Show the same flows in the isolated preview and explain navigation in the existing PR #33.

Keep both sidebar screens mounted to preserve drafts/recovery, but reset settings context on a deliberate new exam. Keep settings outside the content form with a stable sidebar ancestor so Enter cannot create again and receipt transitions cannot discard settings edits. Scope Builder input CSS to its content form to preserve settings control sizing. Use existing role guard and shared write locks; no backend/API/schema extension required.

The supplied instructor credential authorizes sign-in/read-only UI verification, not hosted exam/roster writes or password resets. Temporary harness blocks application-data writes. Never persist supplied credentials in Git, PR text, logs or AI memory. Local dev stale UI must be rechecked after a server restart rather than inferred from source/compiled results.

## 2026-10-24 — Coordinate content/settings revisions and preserve current main

The 2026-11-22 revision uses a verified settings read after a content save because the two editors share a PostgreSQL revision. [Current synchronization decision](tasks/exam-update-confirmation.md)

Confirmed implementation: preserve merged PR #32 through a normal main-to-feature merge, including the new instructor list and rubric editor. Use one synchronous page lock for content/settings/import operations. A verified settings handoff may advance only an exactly matching content revision without replacing dirty fields; a fresh full content GET before PUT also detects submission-lock changes that do not advance `updated_at`. Mismatch means retain the draft, no PUT, explicit reopen. After content writes, retain settings drafts but require explicit reload before settings writes; do not silently overwrite drafts with automatic GETs. Reason: content/settings share an exam timestamp, while first submissions and roster revisions have independent behavior.

Local dev URLs are requested only after implementation/verification. The real authenticated route uses existing services, while the Builder review entry remains wholly synthetic and resets on refresh. No hosted data/schema/key/provisioning write, main merge, teammate approval or end-to-end hosted acceptance is inferred. The requested PR stays subject to normal teammate review.

## 2026-10-24 — Real saved-exam setup, not another disconnected preview

Confirmed user request: show existing6.7 settings and7.5 roster controls on actual/instructor and open a PR; explicit addition: update main before starting. Main was fast-forwarded first to `c779524`, then fresh integration branch created. Reuse existing saved-exam APIs, reviewed partial roster JSON and current CSV parser; no backend/schema/cloud/credential expansion. Reason: mounting old mock envelopes would fail real requests, and both controls require verified saved IDs/revisions. Keep product-level CSV changes/team agreement separate from adapting existing reviewed JSON.

Use explicit create-then-setup, not unapproved extra fields on POST/create or an atomic whole-form claim. Parent owns controlled settings, canonical roster and per-exam uncertainty; fresh actor-bound tokens, exact saved revisions, strict success DTOs, no automatic write retry, no inferred rollback. Unknown/409 settings saves and unknown imports require explicit authoritative GET after pending settles; array identity, POSTrevision or outer remount is not reconciliation. Real `/instructor` never falls back to fixtures. PR previews remain synthetic-only, ordinary builds exclude them, and no actual hosted write/SQL installation is authorized by wiring UI.

New main PR #32 merged during work (`c30f9f4`), after this request started. Preserve/checkpoint tested implementation before normal merge; retain its list/edit/rubric/sample-answer behavior and add setup through a minimal saved-reference hook rather than overwrite it. Recheck revision interaction: settings PUT advances updated_at, so content editor must refresh/rebase safely and not silently discard dirty content. No force push, main merge/auto-merge, teammate approval or hosted acceptance is inferred.

## 2026-10-24 — Hosted test roster for exam retrieval

- **Synthetic students rostered by direct SQL, on a PR #25 sample exam, and published.** Chosen by the user over the `POST /UploadStudentList` path and a seed-script change, for speed. Reason: give 8.5 a hosted student with a visible exam. Consequence: no audit log, not a 7.6 API write check, and not reproducible from the repo.
- Resolved by the later instructor integration: mount `StudentListUpload` on `/instructor` and adapt the reviewed partial-success response. Hosted API write verification remains separate.

## 2026-10-21 — Task 6.6 rubric editor decisions

- **Reopen through an exam list on `/instructor`.** Chosen by the user over a save-screen-only reopen, because instructors must find an exam again after leaving the page.
- **Rubric sent in the same POST and replaced as a whole by PUT.** Follows the 6.4 contract (D9, D12); the form always sends the full rubric it shows.
- **Points kept as typed text in the draft and compared in hundredths.** Reason: inputs can hold partial text, and integer hundredths avoid float rounding; payload uses two-decimal strings as NUMERIC(5,2) expects.
- **Locked exams send only title and instructions,** and the form shows questions and rubric read-only (D11). Validation errors on locked fields are ignored.
- **Client limits stay stricter than the server** (20 questions, 5,000-character sample answers vs. 50 and 10,000). Open: an exam created elsewhere above those limits can't be saved from the form until trimmed; align the limits if that happens.
- **The client shows one generic 409 message** because `authenticatedApiClient` never reads error bodies; `exam_changed` and `content_locked` are not distinguished.

## 2026-10-18 — Task 5.2 seed data decisions

- **Rubrics load as sample exams.** Reason: the schema has no standalone rubric table; criteria require an `exam_id`. Exams are unpublished so they do not appear on student My Exams.
- **60 new synthetic students, not 58 + existing.** Confirmed by user. Course student total is therefore 62.
- **Existing six test accounts are never modified by the seed** (created only if missing). Confirmed by user because teammates already use them. Reason: rerunning previously reset their passwords and roles.
- **Hosted seeding runs `seed_dev_data.py` directly, not `init_db.sh --remote --seed`.** Reason: the latter runs `supabase db push`, which would apply unreviewed migrations to the shared database.
- **Hosted password chosen by the user** (same value as the repo's local dev password) via SEED_PASSWORD; code still refuses to default it for hosted. Repo is private (checked 2026-10-18); the password in code lets repo readers log in as synthetic students in dev.
- **Verification screenshots go in the PR, acceptance SQL goes in `database/README.md`.** Reason: screenshots are point-in-time evidence; queries stay reusable.
- Open: no `exam_assignments` were created for the sample exams; add only if a later grading task needs students assigned.

## 2026-10-21 — Refresh current-main facts without merging the speech PR

Confirmed addition: user asks to update main's current state while resolving this memory bank. Interpretation stated to user: refresh the dated current-main summary, not merge PR #29, push directly to main or apply hosted SQL. Main advanced during the work from `7dc9872` to `3cf3f48` (Exams API PR #30); integrate it unchanged into the existing feature branch and record actual endpoints/contracts/SQL, keeping both prior histories and the distinction between main's1,441-test CI evidence and the speech branch's extra tests. Reason: stale missing-endpoint, local-only and deployed-state claims must not obscure new merged implementation or falsely close hosted acceptance gates.

Main now implements GET/Exams and create/update/content APIs; do not leave their absence as a current blocker. Remaining gates: authorized targeted SQL rollout/hosted grant checks for13–16, real eligible-account/create/update/reload verification, actual saved-Builder control/edit integration, roster response adaptation, invite race, real microphone and later parser/grader/persistence. A successful public health/anonymous401 probe is not an authenticated data or write test. New rubric-definition CRUD is not grading persistence. Historical contradictory setup docs do not authorize rerunning full schema, migrations, seeds or resets on an existing hosted project.

## 2026-10-21 — Preserve both memory histories during the PR #29 resolution

Confirmed user request: resolve the memory bank on the existing feature PR. Decision: first fast-forward to remote `e1fbe17`, then merge main `7dc9872` and reconcile the four shared memory files without deleting either the speech/confirmation history or roster implementation/hosted-read handoff. Reason: preserve teammate work and distinguish dated verification from current branch state. Keep the roster partial-upload decision and unresolved hosted-SQL authority question below; neither a successful simulated speech test nor upstream read-only roster evidence establishes real microphone, parser, grading-save or hosted roster-write acceptance. No main merge/auto-merge, history rewrite, new schema/API behavior or cloud/secret/data writes are authorized by this resolution.

## 2026-10-21 — Explicit confirmation before a voice-command handler

Confirmed user request: implement task14.3 on existing14.1 branch and push to its PR; parser14.2 is scheduled later. Decision: add reusable temporary-proposal confirmation plus sample objects and injected handler on the existing gated speech review page. Do not invent parser agreement, a grader route or a persistence API, or connect recognized words to automatic score/save actions. Reason: the preview can be reviewed/tested now without misrepresenting end-to-end grading. No additional preview build flag/cloud resource/workflow or backend/schema/dependency change is needed.

Provisional UI-only shape: readonly ID/context/kind/criterion ID+label/from/to/max points, finite range validation and frozen reviewed copy. A context key must identify grader, target, criterion and authoritative revision; changed meaning requires a new ID. Confirm alone dispatches the injected callback; Cancel or global non-composing Escape before dispatch never saves. Invalid proposals can be locally dismissed without forwarding malformed data, and disabled confirmation does not disable safe cancellation. Reason: prevent stale-target, accidental keyboard and repeated-action hazards while preserving ordinary grading inputs.

Async decision: once sent, Cancel/Escape cannot promise undo. One local attempt and unknown-outcome context locks persist for the mounted review owner; the real parent/server must preserve operation identity/reconciliation across full remounts/sessions and enforce auth/revisions/idempotency. Synthetic explicit reload only changes in-memory revision; it is neither a remote rollback nor save/reload acceptance. Real parser contract, grader interface, approved save handler and hosted confirmation/reload verification remain open dependencies. Same-PR publication does not authorize approval/merge/auto-merge, real grades/accounts, backend/SQL release or secrets/provisioning. Memory remains AI-only and excludes credentials/audio/transcripts/student data.

## 2026-10-19 — Keep speech and newly merged Builder independent

Confirmed user request: update task 14.1 with new main. Decision: merge `origin/main` `23590a4` (Builder PR #28) into the existing speech branch/PR #29, keep all upstream App/course/GET+POST behavior and all five preview configurations, and resolve shared docs/memory explicitly without destructive resets, history rewrite or force-push. Reason: preserve both reviewed features and teammate history while removing PR conflicts.

The new frontend is exam creation, not a grader. Do not mount speech in it or expand backend/API/schema work to manufacture task acceptance; the previously deferred real grader target and real microphone/provider acceptance remain pending. Refresh dated docs/test evidence and verify the merged head's CI/preview/conflicts; earlier green publication runs do not prove the new merge. Updating the PR authorizes its normal Pages preview only, not main merge/auto-merge, backend/SQL release, cloud provisioning/secrets or real audio/student-data writes.

## 2026-10-19 — Publish the speech review screen with the task PR

Confirmed follow-up: user asks for a preview screen and then memory preservation plus a PR when ready. Decision: reuse the implemented speech screen, enable it only in normal Pages PR artifacts, include actual browser-captured synthetic desktop/mobile/error evidence and request frontend/grader integration review. Reason: teammates can inspect and exercise the real controls without running locally; production must not publish the sample grading screen or screenshots. This supersedes only the previous no-push/no-PR/local-only scope, not no-merge/no-backend-or-data-write boundaries.

Speech is live/native only after explicit hold; automated screenshots/acceptance use a harness-only fake provider and no microphone or third-party speech calls. Keep provider privacy notice, independent typed grading, manual real-microphone gate and missing production-grader integration explicit. Ready for review does not mean full task acceptance, team approval, merge permission or guaranteed browser/provider support. Memory is AI-only continuity and contains no audio/transcript content, credentials or student data; human preview instructions remain in the existing guide/READMEs.

## 2026-10-19 — Preserve earlier speech work on a fresh main-based branch

Confirmed user request: create a new branch from newly merged main for task 14.1. Decision: checkpoint prior dirty speech work on its original local branch (`71ec4d8`), fast-forward local main to fetched `f21cee1`, then create a distinct `feat/task-14-1-push-to-talk` directly from that base and port only the speech feature. Reason: meet the fresh-base request while preserving uncommitted work and new main's My Exams/backend/SQL/contracts. Resolve shared docs/config/memory conflicts explicitly; do not overwrite upstream feature sources, force-push or merge into main.

Main still has no grader, so retain the previously user-approved reusable/local-preview scope. Verify current-base tests/builds/browser behavior before reusing October 15 claims; current 809 frontend/264 backend/29 SQL and deterministic browser checks pass. Keep the production grader and real microphone/provider acceptance gates explicit. Local preview uses native speech only after explicit hold and vendor-processing notice; synthetic automation must not open a microphone or send content to third parties. No new dependency, cloud/database/secret mutation, external publication, PR or deployment is implied by this branch/build request. Human instructions stay outside this AI-only bank.

## 2026-10-15 — Task 8.4 ready for frontend/API review, not merge approval

Confirmed user request: make 8.4 ready for review. Decision: remove PR #23's draft state, request Anil/Rahil's relevant endpoint/contract reviews, and update its description to retain full-task/backend/hosted-account and rollout gates. Reason: user now requests teammate review of the implemented frontend/sample scope despite missing integration dependencies. Supersedes only the earlier keep-draft instruction, not task acceptance, approval/protection, no-merge boundary or the need to sequence the real endpoint before production rollout.

Read-back: source `589cf72` unchanged, non-draft, checks green, conflict-free/MERGEABLE, review required, both requests present. Keep local uncommitted task-14.1 code on its existing branch; no switching, source push, merge, auto-merge or cloud/backend/SQL mutation is authorized/performed by this status request. Local AI memory records the new state without mixing speech work into PR #23.

## 2026-10-15 — Task 14.1 held speech capture and independent typing

Confirmed user request: branch from current main and implement reusable held speech capture, visible words, unsupported/permission handling and keyboard fallback. Branch is `feat/push-to-talk-speech` from pulled main `b6a9f14`, not unmerged task-8.4 PR #23. Main lacks a grader target; request its branch if available, but proceed with reusable hook/control and local input preview rather than invent grading APIs or production integration.

Confirmed follow-up October 15: the user answered "no for now" when asked whether a grader branch/PR exists. Continue reusable/local-preview delivery; actual grader mounting is explicitly deferred, not fabricated or a reason to stop the reusable scope.

Implementation choices: browser-native standard/prefixed recognition, language default en-US, explicit user hold only, stop on normal release, abort on cancel/late-start/lifecycle loss, one fresh recognizer per hold and no auto-restart. Keep final/interim capture separate from the parent's typed grading draft; only an explicit insertion can copy finalized words into the demo notes. Never interpret voice as commands/score changes or submit a grade automatically. Reason: task 14.1 is capture, not the subsequent grading-command workflow, and speech failure must not make grading inaccessible.

Privacy decision: display vendor-processing notice before use, no permission preflight, no app audio/transcript logging/storage/upload, test only synthetic/approved material. MDN confirms some browser services process audio remotely; this is not guaranteed offline/on-device. Tests may inject deterministic recognizers, but no real microphone/transcription accuracy or production grading acceptance is claimed without a human browser check. No new dependency, backend, schema, secrets, hosted resource/account/data write, branch push, PR or deployment is part of this local request.

## 2026-10-21 — Open: who may apply SQL to the hosted project

Open decision: who may apply schema changes to the hosted Supabase project? `database/README.md` requires approval from "a maintainer" without naming one. Options: Anil Kommineni (schema owner) applies; another contributor applies with his written approval. Interim: no hosted SQL is applied without explicit approval. Context: the roster functions were found already installed on 2026-10-21, and no record says who installed them.

## 2026-10-19 — Roster upload saves valid rows; PUT stays all-or-nothing

VIVA team decision, 2026-10-19: `POST /UploadStudentList` saves the valid entries and returns `200` with the rest in `rejected: [{index, code}]`, also when every entry is rejected. `PUT /UpdateStudentList` stays all-or-nothing (`422 invalid_rows`). Reasons: the contract reads Roles §6.5 literally as saving valid rows; the 7.5 form already blocks malformed and duplicate emails, so server-side rejections are mostly `ineligible_student` (course TAs or instructors in an exported list), which should not block the whole roster; a PUT is one edit tied to a revision. Replaces the interim all-or-nothing upload in `docs/api/student-list-contract.md`. Dependency: the 7.5 adapter must accept `rejected` — Cheng-Shun Chuang. Anil Kommineni has not yet confirmed the §6.5 reading.

## 2026-10-19 — Task 6.5 is frontend-only; follow the "01 Exam Builder" design

Confirmed with the user: task 6.5 builds only the form. Reason: the create-exam endpoint is Anil's task 6.4 (`POST /UploadAssignment`, pydantic validation) and its tests are task 6.8; building them here would collide with his tasks. The user chose a course dropdown limited to the instructor's courses. Decision: read it from Supabase under existing RLS (`enrollments_select_self`, `courses_select_enrolled`) instead of adding an endpoint; the server must still check the course role. The user supplied the design image mid-task; per-question sample answers and rubrics are left to task 6.6, and settings/publish stay with the task 6.7 panel for saved exams.

Open (for Anil, listed in `docs/api/exam-builder-contract.md`): text/question limits, whether the server renumbers questions, and whether the rubric is part of the same POST.

## 2026-10-15 — Publish task 8.4 draft with images and conflict verification

Confirmed user request: yes to pushing/opening the draft PR; include preview images, check/update the AI memory bank, and check for merge conflicts after creating the PR. Decision: publish the reviewable frontend/sample scope as draft because the agreed DTO/real endpoint/hosted account acceptance remain missing; preserve both prior feature histories by merging latest main `b6a9f14` into this branch, not main into the feature through destructive resets or a force-push. Main now merges student-list PR #22 and Sprint-1 memory PR #18, superseding earlier separate/unmerged snapshots.

Browser-capture only synthetic page data for PR images, commit human review instructions separately from AI memory, and include images only in the PR build. Read back the actual new PR's CI/preview/mergeability before calling those verified. Permission to publish a PR and its normal frontend preview is not permission to merge, enable auto-merge, fabricate teammate approval, deploy backend/SQL, create hosted accounts, change cloud credentials/resources or use real student records.

Implementation evidence: `09e5ea5` integrates main and publishes draft PR #23. Initial Backend/Frontend/Pages CI passed; hosted synthetic browser flows and all four PNG byte checks passed. GitHub reports MERGEABLE against `b6a9f14`, blocked only by draft/protection, not a conflict. Use the verified Pages PNG URLs in PR Markdown because the private repo's raw-GitHub URLs return unauthenticated 404. Docs/memory-only follow-up heads must have CI/mergeability rechecked; earlier runs are dated proof, not automatic proof for later heads.

## 2026-10-14 — Task 8.4 sample-first student exam list

Confirmed user request: pull newest main, create a new branch for My Exams, use authenticated `GET /Exams`, include title/deadline/submission and loading/empty/failure-retry, coordinate Rahil's contract/Anil's endpoint, and ultimately verify two eligible student accounts plus a no-exams account. Decision: branch `feat/student-exam-list` from pulled main `31af578`; mount the real page at `/student`, use existing Supabase sessions, and provide an isolated sample preview while the scheduled-later endpoint is unavailable. Do not copy unmerged task-7.5 work, invent agreement, silently substitute lowercase metadata `/exams`, or claim full hosted completion.

Implementation choices (proposed, not team-agreed): exact identity-bound envelope, positive BIGINT strings, nullable due date/own active submission, six existing processing states, strict malformed/unpublished response rejection and maximum 1,000 rows. Main lacked a general backend client, so add a narrowly scoped read-only transport instead of refactoring unrelated adapters. Require fresh session/page identity equality and discard prior-account/late responses. Processing state is not final Submit state; UI must not infer re-upload permission or feedback access.

Reason: schema/Role PDF establish eligibility intent and enum/storage types but not JSON, ordering or pagination. Main `GET /exams?course_id=...` lacks submission state and differs from the requested API. The live uppercase routing probe returned anonymous 404; it is not an authenticated eligibility test. Sample eligibility follows existing active profile, course-student enrollment, active exam assignment and publication; `enrollments` has no active flag.

Remaining coordination: Rahil approves/adjusts response/labels/pagination; Anil implements authenticated eligibility and own active attempt projection; then adapt frontend and verify hosted approved synthetic accounts. This frontend task performs no cloud deploy, hosted account/data/schema/secret write, infra apply, push/PR or merge. Synthetic sample/SDK browser passes and 758 local tests are evidence only for the implemented local scope. Human-facing handoff stays in `docs/api/student-exams.md`; memory remains AI-only.

## 2026-10-14 — Publish task 7.5 for mock-scope review

Confirmed user request: push to GitHub and open a PR if good enough, and provide the frontend preview. Decision: publish the thoroughly tested reusable/mock scope as a ready-for-review PR to main, request Rahil's contract review and Wei-Ju's setup integration review, and verify its normal frontend-only Pages PR preview. Reason: the approved provisional UI and safety boundaries are reviewable while actual format/API/Builder contracts are pending. This supersedes only the earlier local-only/no-PR restriction. Do not claim team agreement/hosted persistence, merge or enable auto-merge, install a backend/migration, change paid plans/secrets or use real student data.

## 2026-10-14 — User authorizes provisional mocks for task 7.5

Confirmed user follow-up: "just mock them for now and do as much as you can." This supersedes the earlier stop-before-parser gate for this **mock-only** local scope. Build reusable StudentListUpload selection/preview/row validation/confirmation and an isolated manual setup demo without claiming the real Builder exists or Rahil approved an API. No real backend/schema/roster/cloud changes, PR/push or teammate approval are inferred.

Mock implementation choices, not team agreement: UTF-8 CSV with exact trimmed email required and full_name/sis_user_id optional, 1 MiB/1000 rows; duplicate/invalid files block the whole import; POST `/UploadStudentList` JSON `{exam_id,students}` with canonical full roster/counters; add-only existing-row retention/skipping and pending invites for synthetic unknown accounts. PUT `/UpdateStudentList` replacement/removal/reactivation and actual API concurrency/row-error formats remain open. Isolate parser/types/adapter for replacement after agreement; no new dependency or production App mount.

Recovery decision: never optimistically clear/replace the parent roster, silently drop existing metadata or retry uncertain writes. Use confirmed complete results only, guard latest parent snapshot and stale contexts, mark sent abort/network/unexpected success unknown and require authoritative roster reload. Local lock persists through inner exam switches, but outer remount resets it; real setup owner must preserve reconciliation state across lifecycles. Reason: client mocks cannot prove a server transaction rolled back or substitute for backend authorization/atomicity.

## 2026-10-14 — Task 7.5 student-list upload and parser coordination gate

Confirmed user request: pull main, create a separate task-7.5 branch, implement a StudentListUpload section with preview/row feedback/confirmation and mocked API tests while preserving the existing roster on failure. Confirmed prerequisite: agree supported file format and required columns with Rahil before building the parser; coordinate POST `/UploadStudentList` add/import semantics with PUT `/UpdateStudentList` removal behavior. Main `e208e85` includes merged task-6.7 PR #20; local task branch is `feat/student-list-upload`.

Open, not decisions: actual format/columns/request and response shapes; append vs replace, duplicate/reactivation and pending-invite behavior; exam setup/Builder branch or approval for reusable/mock-preview delivery. The repo schema and endpoint names do not settle these. Ask for the agreement/branch and stop before inventing a parser/API contract or roster replacement. Mocking API responses is authorized for testing, not authority to create hosted student records, deploy a fabricated backend or claim live persistence.

## 2026-10-14 — Resolve PR #20 again, preserving new main changes

Confirmed user request: resolve merge conflicts again. Scope remains task 6.7 / PR #20, not an actual merge into main. Main `d8c8186` adds task 4.6 role-route guards and the revised task 9.2 upload contract. Decision: merge main into `feat/exam-settings-panel`, retain its executable additions and contract verbatim, reconcile both doc/memory histories, test and push a normal merge commit. Narrow implementation correction: align package/lock root engines and README to Node 22.22+, because inherited 20.19/22.12 support conflicts with locked react-router 8.4.0's >=22.22.0 requirement; no dependency resolution changes and CI Node 24 remains suitable. Reason: integrate teammates' reviewed work without losing the settings/upload controls or independent PR-only mock preview. Do not loosen backend authorization to mirror client routing, fabricate Builder integration, rewrite history, apply SQL, bypass review, enable auto-merge or independently deploy backend code.

## 2026-10-13 — Resolve PR #20 against main without merging it

Confirmed target: the user answered yes when asked whether "6.9 task branch" meant task 6.7 / PR #20. Main now includes PR #19 upload code (`a73bffd`). Decision: merge latest main into `feat/exam-settings-panel`, preserve both feature histories/code/docs, use a single combined CORS middleware, test the combined branch, and push the conflict resolution. Do not merge PR #20 into main, apply SQL, enable auto-merge, bypass approval, or independently deploy backend code. Existing approvals may be dismissed by the new push; respect stale/last-push approval requirements and request fresh review if needed. Full Builder/API/RPC/hosted gates remain unchanged.

## 2026-10-12 — Preserve all work and update PR for merge review

Confirmed user request: store all changes in the AI-only memory bank, then update the PR for merging. Implementation decision: push the verified handoff, mark PR #20 ready for review of the reusable scope, and request `anilkommi` / `WeiJuLi`, while retaining unresolved full-task/release gates. Reason: user now wants the PR moved beyond draft visual review; this supersedes the earlier keep-draft decision, not the need for teammate approval or the factual pending Builder/API/migration work.

No authority inferred to merge, enable auto-merge, waive the backend pre-PR report, weaken branch protection, apply SQL, or independently deploy backend code. Merge itself will invoke existing backend CD because the PR changes backend files; SQL is not installed by CD. Reviewers must acknowledge/deal with that sequence before approving a merge. Readiness for review does not mean the application feature is fully complete or live.

## 2026-10-12 — Review-only mock preview in task 6.7 PR

Confirmed user request: include the manual UI preview in the PR to visualize the result and explain Figma fidelity. Implementation decision: publish a draft review PR, because real Builder/API agreement/migration/hosted task acceptance remain pending. This supersedes only the earlier local-only/no-PR restriction, not the boundary against unreviewed database/backend deployment.

Use the actual reusable panel in a clearly labelled synthetic React-memory demo, with no Auth/API/storage calls. Ship its extra HTML/code/screenshots only in PR artifacts, not ordinary main builds. Figma fidelity is a task-scoped functional adaptation with the source geometry/tokens/type sizes; Inter fallback/native controls and omitted out-of-scope controls are explicit, not a pixel-perfect/whole-Builder claim. Reason: reviewers need reproducible interaction and visual evidence without confusing it with production integration or hosted persistence.

## 2026-10-12 — Task 6.7 reusable settings scope

Confirmed user decision: create a separate task-6.7 branch and, because the real Builder/API contract is unavailable, **build reusable panel/API; integration pending**. Branch `feat/exam-settings-panel` starts from main `e722ef8`, not the unmerged task-6.3 upload branch. Reason: avoid fabricating Wei-Ju's Builder or pretending Anil agreed to unpublished API fields.

Implementation choices, not team-agreed contract: parent-controlled `{dueAtLocal,isPublished,graderIds}`; proposed API fields `due_at`, `is_published`, `grader_ids`, and required update revision `expected_updated_at`; server-only service-role RPCs reuse existing schema and atomically save settings plus assignments. No mandatory future deadline or minimum grader count. Backend checks active profile/current course roles; account-level admin does not override; TA read access requires assignment. The shared whole-Builder transaction must be agreed with Anil before integration.

Scope boundary: local code/tests/docs only. Database owner must review/apply the migration; merge/deploy workflows do not apply it automatically. No hosted records, cloud release, PR/push, or teammate messages were authorized/performed by this task. Figma additional settings, previews, voice input, results, and broader walkthrough remain outside this change. Human-facing handoff: `docs/api/exam-settings-contract.md`.

Memory updated: 2026-10-14. Source documents reviewed: 2026-09-22 (plus `docs/Roles and Permissions.pdf`, PR #7, cited for tasks 4.5, 6.3 and 6.7). Task 4.6 route-guard decisions below are preserved from main. Earlier local-only/draft/open-PR decisions are dated snapshots superseded by the latest confirmed scope/status.

## Durable product decisions in both documents

These principles are repeated consistently enough to treat them as current direction unless the team explicitly changes them:

- VIVA is a web application for the complete recorded oral-exam workflow.
- AI assists a human grader; it does not finalize grades.
- Suggestions must point to existing, timestamped transcript evidence.
- The backend validates that cited segments exist and belong to the correct submission.
- Graders can accept, override, or annotate each suggested score.
- Voice controls have keyboard equivalents.
- Structured data belongs in PostgreSQL and large recordings belong in object storage.
- Upload, transcription, and grading are separate steps; transcription is asynchronous.
- Approved grades are exported to Canvas through a manually uploaded CSV in the MVP.
- Development data should use mock recordings and synthetic students rather than real protected student records.

## Provisional technical choices

The documents propose the following, but no implementation or architecture decision record exists yet:

- React/TypeScript/Vite/Tailwind frontend on Cloudflare Pages.
- Python backend on Cloudflare Workers.
- Supabase PostgreSQL and Supabase Auth.
- Cloudflare R2 and Queues.
- AssemblyAI for timestamped transcription and speaker diarization.
- VT ARC LLM API for grading suggestions.
- Web Speech API for grader voice commands.
- GitHub Actions, Wrangler, Docker, pytest, Vitest, and Playwright for delivery and verification.

## Confirmed decisions after the source documents

2026-09-25 — Pages deployment mode
Decision: Use a Cloudflare Pages Direct Upload project, with future frontend deployments uploaded by GitHub Actions.
Reason: The user selected GitHub Actions as the build/deploy owner.
Consequences: The Pages project has no Cloudflare Git source; switching that same project to Git integration later is not supported. Application code and GitHub Actions workflows still need implementation.
Supersedes: The previously unspecified Pages deployment mode.

2026-09-25 — Existing Supabase project
Decision: Import the existing healthy `VIVA` project in organization `yrfrghuietftrkeiodvj`, region `us-east-2`, into Terraform rather than create a second `VIVA Dev` project.
Reason: The existing project matches the requested region and avoids duplicate resources and possible extra billing.
Consequences: Terraform ignores changes to the existing database password and instance size; future plans must show no unintended changes to the project. Local Terraform state must be protected and migrated to a shared backend before team use.
Supersedes: The initial scaffold that would have created `VIVA Dev`.

2026-09-25 — Cloudflare budget alert
Decision: Create $1, $5, and $10 USD account-wide Cloudflare budget alerts for `cchengshun@vt.edu` through the Cloudflare API, outside Terraform. The $1 warning was approved first; $5 and $10 were added as escalation warnings during the minimum-cost audit.
Reason: The current Cloudflare Terraform provider lacks the `billing_budget_alert` type and `total_spend_dollars` filter even though the account's live API offers them.
Consequences: The alerts are informational only and reset each billing cycle; they do not cap usage or charges. `infra/terraform/create-budget-alert.mjs` is the idempotent creation command. A token with Notifications Write is required.

2026-09-25 — Minimum-cost development posture
Decision: Keep Supabase on its existing Free/Nano tier with no add-ons, Cloudflare Workers without a Paid subscription, R2 on private Standard storage, and the Queue consumer disabled until code is tested. Limit future consumer concurrency to one initially.
Reason: The live account audit found these are the lowest-scale settings currently in use, with no deployed Pages or Worker application and no Queue producers/consumers. Standard R2 storage qualifies for the free tier; its Infrequent Access class does not.
Consequences: Future upgrades, uploads, queue producers, and external transcription/AI integrations need a cost review and application-level usage limits. The one-consumer limit is not a spending cap and can cause a backlog to expire after 24 hours.

2026-09-26 — AI-only memory bank
Decision: Use `memory-bank/` only to preserve context between AI assistant sessions, not as human-facing documentation or authoritative project status. `AGENTS.md` directs future AI sessions to read and update it.
Reason: The user explicitly designated the memory bank for AI memory preservation only.
Consequences: Keep setup and project guidance in human-facing READMEs. Verify dated memory against current files and services, and never place secrets or student data in memory files.

2026-09-29 — Repository branch split and review policy
Decision: Place `frontend/`, `backend/`, `worker/`, and a PR template on `main` through a reviewed pull request. Keep **all tracked Terraform files**, including the earlier scaffold, only on `feat/cloud-infra`. Require a pull request and one teammate approval for changes to `main`, with direct pushes rejected.
Reason: The user explicitly requested this layout, confirmed that the older Terraform scaffold should also be removed from `main`, and specified a reviewed PR plus proof of a blocked direct push as acceptance criteria.
Consequences: The local Git-ignored Terraform state must be preserved. GitHub branch protection requires a separate live settings change and read-back; a PR template alone cannot enforce review.
Review assignment: On 2026-09-29, the user approved requesting review from any existing repository collaborator. PR #1 was subsequently reviewed and merged.
Implementation evidence (2026-09-29): GitHub reported the intended `main` protection, rejected a direct push with `GH006`, and left `main` unchanged. PR #1 was subsequently approved and merged on 2026-09-29 (`19edef2`).

2026-09-29 — Final infrastructure acceptance and PR destination
Decision: Treat the four user-provided Supabase/Postgres, Pages/Workers, Terraform-authentication, and private-R2 criteria as strict gates before calling the jobs done or opening the `feat/cloud-infra` PR. Wait for real application code; do not deploy a health-only Worker or placeholder Pages site to satisfy the gate. Once all gates pass, target the infra PR to `main`.
Reason: The user explicitly confirmed these as the final job requirements, rejected placeholder deployment, and selected `main` as the eventual PR base.
Consequences: No infra PR is open while the Worker endpoint and deploy jobs are absent. Merging a future infra PR would put Terraform on `main`; do this only after review and the four gates pass. Keep current Terraform state private and unchanged in the meantime.
Supersedes: The earlier decision that Terraform should remain only on `feat/cloud-infra` permanently. That remains the present branch state, not the future merge destination.

2026-09-29 — Frontend toolchain versions (Sprint 1 task 1.2)
Decision: Scaffold `frontend/` from the current official create-vite 9.2.1 `react-ts` template (React 19, Vite 8, TypeScript ~6.0, oxlint) and add Tailwind CSS v4 through `@tailwindcss/vite`. Require Node `^20.19.0 || >=22.12.0`.
Reason: Sprint task 1.2 specifies React 19 + Vite + TypeScript + Tailwind without versions; the current template is the maintained default, and Vite 8's Node floor is documented upstream.
Consequences: The design document's Vite 7 / TypeScript 5 numbers are superseded for the frontend. `@vitejs/plugin-react` 6 requires Vite 8. Linting uses oxlint (template default), not ESLint. Vitest (task 1.8) and Pages deploy (task 1.9) build on this layout.
Supersedes: Design-document version numbers for Vite and TypeScript.

2026-09-29 — Manual deployment of real frontend shell
Decision: Merge the latest `main` into `feat/cloud-infra` and manually deploy the actual React/Vite frontend shell to the existing Pages Direct Upload project. Continue to withhold placeholder Worker deployments and the infra PR until every final gate is met.
Reason: The user explicitly requested a manual deployment test after the frontend became available on `main`, while the prior rejection of placeholder code and strict PR gates still apply.
Consequences: A successful Pages deployment proves only frontend hosting, not an API Worker endpoint, Supabase native client connectivity, GitHub Actions jobs, or completed application features.
Implementation evidence: `npm run lint` and `npm run build` passed; Cloudflare reported a successful production deployment of main commit `178146f`; the Pages production and immutable deployment URLs returned HTTP 200 on 2026-09-29. Worker records remained undeployed, so no infra PR was opened.

2026-09-29 — Dedicated Postgres connection-check login
Decision: Create `viva_native_probe` as a narrowly scoped database LOGIN role outside Terraform, store its random password in a mode-0600 Linux-home file outside Git, and verify it with a native PostgreSQL client through Supabase's IPv4 session pooler. Do not use it as an app/CI/migration identity.
Reason: The user requested native connection proof and a database-specific account without sharing or resetting the existing `postgres` password. The current Supabase Terraform provider has no database-role resource, and the workspace cannot route IPv6 to the direct host.
Consequences: The native-client acceptance gate is met via the session pooler. The role has no application-data grants and a one-connection limit. TLS 1.3 was negotiated with `sslmode=require`, which does not verify server identity; the project CA certificate is still needed for `verify-full`. Server-side SSL enforcement was off and was not changed because enabling it can briefly reboot the database. A future backend needs a distinct role and privileges after schema/RLS design.

2026-09-29 — Task 9.2 MVP submission behavior (provisional)
Decision: For the MVP only, students may re-record before Submit; Submit makes the submission final and locked (A1); transcription starts right after Submit as one job for that submission (A2); no waiting for the due date and no scheduler (A3).
Reason: The user chose the simplest behavior after the team replied that it may "first implement one of them or let the instructor select attempts." The design documents do not say whether Submit locks, whether resubmission is allowed, or what happens at the due date.
Consequences: A1–A3 are current MVP assumptions, not documented facts or permanent architecture. Configurable/multiple attempts are deferred to the next team meeting and are not designed. The Submit endpoint has no owner.
Supersedes: The earlier task 9.2 wording that labelled Submit-locks and transcribe-at-Submit as documented.
Superseded on 2026-10-07: A1 (Submit locks) and A2/A3 (transcription right after Submit, no deadline wait) are withdrawn; see the next entry.

2026-10-07 — Task 9.2 upload endpoints and resubmission (team decision)
Decision: Use `POST /UploadUrl` to start an upload and `POST /CompleteUpload` for completion; the browser uploads directly to R2 in between. Completion finds the pending upload, inspects the real R2 object, compares actual size and content type with the expected values, rejects a mismatch, records the verified metadata, and links the upload to the student's submission (Figure 4's "insert metadata into Postgres" step). Students may resubmit before the deadline following the merged schema (`exams.allow_multiple_attempts`, `submissions.is_active`); `/CompleteUpload` re-checks the deadline at completion time so a URL issued just before the deadline can't be completed after it (`403 exam_closed`; only an upload whose earlier completion succeeded returns its stored result after the deadline, and only after the auth, ownership, and roster checks). The server picks the R2 bucket from `kind` (recordings or reports); clients never name a bucket. Completion does not lock or finalize and does not queue transcription. Pending upload state must persist between the two calls.
Reason: The team agreed these behaviors; `/CompleteUpload` adopts the name in `docs/Roles and Permissions.pdf`, and resubmission follows the merged `database/viva_schema.sql`. The contract was also aligned with the Roles document's auth order, `app_metadata.role`, roster checks via `exam_assignments`, and 403-for-permission/404-for-absence rule, and with the schema's ID types.
Consequences: GET vs POST and the completion name are no longer open. The Roles document still shows the GET method for `/UploadUrl`; it is a teammate's artifact and was not edited. Remaining dependencies: C1 storage for pending upload state and C2 verified metadata/report storage in `submissions` (schema has neither), G1 unowned submission/finalization and transcription queueing, R1 R2 retention of submitted/superseded files (no document defines it; inactive `submissions` rows are not an object-retention rule), V1 presigning on Python Workers, V2 limits. The contract sets no video-before-report rule; report-only storage is part of C2. Per-question recordings are dropped because the schema stores one video per submission (an inference from the schema, not a separate team decision).
Supersedes: The 2026-09-29 task 9.2 MVP assumptions A1–A3 and the `POST /UploadMedia` working name.

2026-09-30 — Open cloud-services review before final deployment completion
Decision: Open the `feat/cloud-infra` PR to `main` now and request review from existing teammates. Keep the pending real Worker endpoint and deployment jobs explicit; do not mark all four infrastructure tasks done.
Reason: The user explicitly requested a PR for cloud services "for now" and asked others to review, after the missing Worker and CI/CD work had been explained.
Consequences: Preserve the latest reviewed `main` upload-contract documentation in the infra branch, update stale PR-gating language, and request eligible collaborators rather than the PR author. Creating this PR does not authorize merging it or deploying placeholder code, changing cloud resources, or enabling the queue consumer.
Supersedes: Only the PR-opening restriction in the 2026-09-29 final infrastructure acceptance and manual-deployment decisions. The four task-completion criteria, no-placeholder decision, `main` destination, secret handling, and minimum-cost posture remain unchanged.
Implementation evidence: [PR #4](https://github.com/Ulrixon/VIVA/pull/4) opened on 2026-09-30 from `feat/cloud-infra` to `main`; GitHub confirmed review requests for `WeiJuLi`, `rcdesai29`, and `anilkommi`. No merge or cloud changes were run.

2026-10-01 — Backend scaffold on Cloudflare Python Workers (task 1.3)
Decision: Scaffold `backend/` as FastAPI on Cloudflare Python Workers using pywrangler (`workers-py`) and `workers.asgi.entrypoint`, deploying to the existing Terraform-created Worker `viva-dev-api` with `workers_dev: true`. `GET /health` returns `{"status","version"}`, where `version` comes from the `BUILD_VERSION` var (default `dev`, set to the short commit SHA at deploy with `--var`). The FastAPI app lives in `src/app.py` (no Workers imports, so pytest can load it) and `src/entry.py` holds the Workers glue.
Reason: The user's assigned task specifies FastAPI on Python Workers with Wrangler and a `/health` endpoint whose deployed response includes the build version. Cheng-Shun approved deploying to his account. The account had no `workers.dev` subdomain; the user registered the dashboard default, `cchengshun.workers.dev`.
Consequences: This is task deliverable code, not a placeholder deployed to satisfy the infra gate, but it does give `viva-dev-api` a live endpoint. Cloudflare's FastAPI template requires Python >=3.13; the Workers runtime bundles CPython 3.14 (Pyodide). Preview URLs are enabled by default because `preview_urls` is unset. PR #5 merged into `main` as `f98f06f`; the live version verified on 2026-10-01 is `2e842aa`. Terraform/Wrangler ownership was subsequently checked and reconciled below.
Supersedes: Nothing; it implements the FastAPI side of the open framework conflict for this task without a formal team decision.

2026-10-01 — Backend pre-PR check for every backend API PR
Decision: Before each backend PR, deploy with `backend/scripts/deploy.sh` and paste the Markdown report from `backend/scripts/pre-pr-check.sh <task-id>` into the PR. Section A covers pytest plus per-task acceptance criteria in `backend/acceptance/task-<id>.sh` against the deployed Worker. Section D covers whether the deployed version is current, startup time, bundle size, Workers Logs, and latency. Any ❌ fails. ⚠️ items need an explanation in the PR. The deployed `BUILD_VERSION` is the last commit that changed `backend/`, so docs and memory-bank commits do not force a redeploy.
Reason: The user asked for a repeatable pre-PR check whose record appears in each backend PR. Cloudflare's limits page (updated 2026-09-05) gives a 64 MiB uncompressed Worker size for Free and Paid and no compressed limit (the earlier 3 MB-compressed advice was outdated), plus a 1-second startup limit. Python Workers reported 2867–3040 ms at deploy yet deployed, so startup time is recorded as ⚠️, not a failure.
Consequences: The PR template has a "Backend pre-PR check" section and a checklist item. Workers Logs (`observability.enabled`) is set in `wrangler.jsonc`; the infra ownership update below prevents Terraform from resetting it.
Supersedes: Nothing.

2026-10-01 — Backend merge and manual cloud-status update for PR #4
Decision: Synchronize newly merged `main` backend PR #5 into `feat/cloud-infra` and update PR #4 with verified manual provisioning/deployment status. Leave the API record's `subdomain` and `observability` to the backend's checked-in Wrangler configuration through scoped Terraform `ignore_changes`.
Reason: The user requested the backend merges and manual cloud-service status. A read-only plan found Terraform's defaults would disable the manually deployed API endpoint, preview URLs, and logs. Preserving Wrangler's existing settings is a required compatibility fix, not a new deployment.
Consequences: The development cloud foundation is provisioned, and Pages/API are manually deployed. The transcription Worker remains undeployed and Queues idle; Actions deploy jobs are absent, so the original full deployment-job criterion remains incomplete. Ignoring these API settings also means Terraform will not audit/reconcile their future drift; use Wrangler release checks. No live apply, release, queue activation, or DB-role change was performed for the PR update.
Implementation evidence: On 2026-10-01 Pages returned 200; `/health` returned 200 with version `2e842aa`; an unknown route returned JSON 404; native Postgres probe succeeded with TLS 1.3; anonymous R2 access returned 401; billing alerts were enabled. After the scoped ownership fix, Terraform plan reported no changes and validation/format checks passed.

2026-10-01 — Credential-free Terraform validation CI in PR #4
Decision: Add configuration-only GitHub Actions validation to `feat/cloud-infra`/PR #4, using direct Terraform commands rather than the credential-loading `run.mjs` wrapper. Run formatting, backend-disabled readonly provider initialization, and validation for relevant PRs to `main`, relevant `main` pushes, and manual dispatch after the workflow reaches the default branch.
Reason: The user explicitly requested Terraform validation CI in the existing cloud-services PR. No cloud credentials or shared state are needed to validate configuration; avoiding duplicate feature-push runs and canceling superseded runs limits unnecessary Actions usage.
Consequences: Pin Terraform 1.16.4 and action commit SHAs, retain the provider lockfile, grant only `contents: read`, and impose a ten-minute timeout. Do not plan/apply, authenticate live cloud services, deploy applications, upload state, or change branch protection. A path-filtered workflow should not become globally required without an always-triggered gate. The original deployment-job acceptance clause remains incomplete.
Implementation evidence: Clean temporary checkout formatting, readonly backend-disabled initialization, and validation passed without cloud credentials; YAML/security review passed. Live GitHub check results must be read from PR #4 before claiming a successful hosted run.

2026-10-10 — Backend auth dependencies (task 4.5)
Source: `docs/superpowers/specs/2026-10-10-auth-middleware-design.md`; authorization rules from `docs/Roles and Permissions.pdf` (PR #7), §3, §6.1, §6.6, §7.
Rulings (implementation choices, per the spec): ask Supabase Auth (`GET {SUPABASE_URL}/auth/v1/user`) on each protected request instead of verifying the JWT locally, because local verification alone would let a deactivated user's token work until it expires (PDF §7 case 13), at the cost of one network call per request; FastAPI dependencies instead of global ASGI middleware, so each route declares its role; Supabase unreachable or unexpected response returns 503, not 401; role is read only from `app_metadata.role` (empty means `student`; `user_metadata` is never read); an unrecognized role value passes only a route that lists it; missing configuration fails closed with 500. Status codes: 401 (with `WWW-Authenticate: Bearer`) for missing/invalid/expired/signed-out/banned, 403 wrong role, 503, 500.
Open decision: should the backend also read `users.is_active` on each request? — rely on the PDF §6.6 ban plus sign-out / add a database lookup once a backend database client exists — rely on §6.6 ban plus sign-out.
Open decision: should the backend expose `GET /Me`? — add it / keep it proposed per the PDF — not added; no route uses auth yet.
Dependency: a backend database client for course-role and ownership checks (steps 3–4) and any `users.is_active` read — owner not identified; needs team assignment.
Verified 2026-10-10: the Supabase project signs access tokens with ES256 (public JWKS fetched; a project member confirmed the dashboard shows ECC P-256 as the current key).
Unverified: access-token expiry is assumed to be the Supabase default of 3600 s (the PDF's one-hour role-change window, §6.3, relies on it).
Unverified: the 503 mapping for network errors and the 5 s timeout were exercised only on CPython with httpx `MockTransport`; the local `pywrangler dev` check observed only the 401 path, so error/timeout behavior inside the Workers (Pyodide fetch-based) runtime is unverified until a deployed route exists.
Consequences: adds public `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to `backend/wrangler.jsonc` `vars` and moves `httpx` to runtime dependencies. Merging to `main` triggers `backend-deploy.yml`, which deploys `viva-dev-api`.
Implementation evidence: see `progress.md` (2026-10-10 update). Status: merged on 2026-10-11 via [PR #16](https://github.com/Ulrixon/VIVA/pull/16) as `e722ef8`; its backend deploy run succeeded.

2026-10-10 — Task 4.1 signup with passcode
Decision: Signup is frontend-only through Supabase Auth (`signUp`, `verifyOtp` type `signup`, `resend`); vt.edu and the student role are enforced by the existing schema CHECK and trigger, with the page's vt.edu check as early feedback only. Source: `docs/Roles and Permissions.pdf` §6.1 and `database/viva_schema.sql` (PR #7); approach approved by Rahil in the task 4.1 design review.
Reason: The schema already enforces both rules server-side, so no backend endpoint is needed.
Open decisions: SMTP provider and owner; password rules (currently Supabase's setting); whether to collect full name at signup.
Dependency: custom SMTP on the hosted project, then a Confirm signup template containing `{{ .Token }}` — Supabase project owner / team.

2026-10-12 — Task 6.3 reusable delivery while Exam Builder is unavailable
Decision: Pull latest main and create `feat/exam-document-upload`; deliver a reusable React attachment control and authenticated backend route for already saved exams, with Builder integration explicitly pending.
Reason: The user requested task 6.3 and selected this scope after inspection found no published Exam Builder/exam API on main or in open dependency PRs.
Consequences: Keep upload/storage helpers under existing backend source. Reuse existing `exam_documents` schema and private reports bucket; do not invent a full Builder, exam CRUD, duplicate schema, hosted fixtures, or teammate sign-off. Coordinate API/UI with Anil and binding/prefix with Rahil through the handoff. Hosted acceptance is still required before the task is called complete.
Implementation choices, not product decisions: raw application/pdf POST with an encoded filename; decimal-string BIGINT responses; 10 MiB/1000-page limits; trusted service-key PostgREST writes because attachments have deny-all RLS; validation before writes, compensating cleanup on known failures, and 409/preserve-object for an uncertain DB outcome. Follow the Roles PDF's course instructor permission, not exam-created-by ownership or blanket admin access. No live deployment/account/schema/storage write was performed.

2026-10-12 — Task 6.3 PR and Worker Supabase credential
Decision: Publish the task branch as a reviewed PR, with tests and incomplete acceptance gates explicit. At the user's subsequent request, configure the existing `viva-dev-api` Worker with a dedicated Supabase secret key (`viva_dev_api`) under `SUPABASE_SECRET_KEY`.
Reason: Cloud-readiness inspection found no privileged database runtime secret even though health/CI could pass; the user then explicitly authorized access setup.
Consequences: The secret uses service_role privileges and bypasses RLS, so backend course/profile authorization is mandatory. Keep values out of Git, logs, frontend, memory, and Terraform state. Secret-name read-back and zero-row Data API read succeeded; health/build remained unchanged. This does not authorize merging, upload-code deployment, account/exam creation, or an actual hosted PDF write. Builder and live acceptance remain pending. A Pages preview alone is not upload proof; the component is unmounted and preview CORS is not enabled.

Confirmed storage placement (2026-10-12): `SUPABASE_SECRET_KEY` is a **built-in per-Worker Worker Secret**, API type `secret_text`, on `viva-dev-api`; it is not an account-level Cloudflare Secrets Store binding. Name/type metadata was rechecked without retrieving the value. The source key remains managed by Supabase under `viva_dev_api`; no migration to another secret manager was requested or performed. GitHub deploy tokens remain GitHub Actions secrets, and local Management tokens remain separate Git-ignored credentials; do not claim all project credentials were moved into Cloudflare.

2026-10-13 — Frontend role route guards (task 4.6, Wei-Ju)
Decision (user, Wei-Ju): each account role sees only its own views: `/student`, `/instructor`, `/admin`. **Admin gets no access to student or instructor views.** Any other path, or a wrong-role path, redirects (with `replace`) to the caller's own home.
Reason: the task title says "send each role to its own views"; the user first chose admin access to all views, then reversed it the same day. This matches backend #16 and PR #20 (no account-admin override).
Decision (user): a missing/empty `app_metadata.role` (undefined, null, '') means `student`; an unrecognized non-empty value signs the user out and shows a notice on the login page.
Reason: the signup trigger `handle_new_user` writes `role = 'student'` only to `public.users`, never to `app_metadata`, and backend `auth.py` treats an empty claim as `student`. Rejecting a missing role would have signed out every self-registered student once signup (PR #17) lands. The seed script sets the claim, so seeded test accounts do not show this.
Consequences: the guards are UX only; backend authorization remains authoritative. TA is a per-course role, not an account role, so no TA routes exist. Sign-out in `onAuthStateChange` is deferred with `setTimeout` because Supabase warns against calling its methods inside that callback.

## Blocking decisions before implementation

### 1. Backend framework

**Conflict:** The proposal and Sections 2–3 of the design document specify FastAPI. Section 4.1 and the architecture figure specify Flask.

**Current implementation (2026-10-01):** PR #5 implements a FastAPI health scaffold on Python Workers and its manual deployment is verified. Align the older Flask references with this implementation and confirm the feature dependency/API conventions; do not treat the health scaffold as proof of full database/application compatibility.

### 2. MVP AI boundary

**Conflict:** AI-proposed scores are described throughout the core grading flow and MVP, while “auto grading using AI” is also listed as a stretch goal.

**Decision needed:** Define whether MVP includes evidence retrieval only, criterion-level score suggestions, or another clearly bounded behavior. Human approval should remain mandatory under the current principles.

### 3. Roles and authorization

**Conflict:** The text defines instructor, TA, and student. The architecture figure adds an admin view, and the chair persona implies cross-section reporting.

**Decision needed:** Define the MVP role matrix, course/section boundaries, grader assignment rules, and who can approve, export, or view aggregate data.

### 4. Submission upload contract

**Gap (corrected 2026-09-29 after visual inspection of design Figures 1 and 4):** `POST /UploadVideo` in Figure 4 and in the proposal is the browser's upload to R2 through the signed URL, not a backend endpoint. Figure 1 only lists a Media Controller operation labeled "Upload Media". The design documents define no backend completion endpoint (the later Roles document names it `POST /CompleteUpload`). In Figure 4, R2 notifies the Media Service, which records the submission. The design does not say how the backend safely confirms a direct R2 upload.

**Decision needed:** Specify create-upload, finalize-upload, object validation, idempotency, size/type limits, expiry, abort/retry, and cleanup behavior.

**Status (2026-10-10):** Revised in [PR #10](https://github.com/Ulrixon/VIVA/pull/10) (open) per the 2026-10-07 team decision above: `POST /UploadUrl`, direct R2 `PUT`, `POST /CompleteUpload` with server-side R2 verification; Roles-document auth; schema ID types; resubmission before the deadline, re-checked at completion. Open items are now C1 (pending upload state storage), C2 (verified metadata/report storage in `submissions`), G1 (finalization and transcription queueing owner), R1 (R2 file retention policy), V1, V2, and an unassigned cleanup job. On 2026-10-10 the contract was aligned with merged Sprint 1 work and PR #16 (course-role check, auth response shape, atomic completion, signed `Content-Length`). The 2026-09-29 status below is history; its A1–A3, `/UploadMedia` name, and product questions (3) and (1) are superseded.

**Status (2026-09-29, task 9.2, third revision, pushed to PR #3):** `docs/api/upload-contract.md` (branch `feat/upload-url-contract`, PR #3) separates three kinds of statement. *Documented facts:* re-recording is available before final submission (design 5.3, Figure 10); exams have due dates (design 5.2); one transcription job per submission (Table 2); a job is placed "after a video is uploaded" and retried, then error status (design 2.7); one submission row per student submission (design 2.5); role comes from the Supabase token (Table 2); the Sprint 1 plan names FastAPI on Python Workers for task 1.3. The documents do not say whether Submit locks, whether resubmission is allowed, what happens at the due date, or exactly when transcription starts. *Current MVP assumptions, not team decisions:* A1 Submit makes the submission final and locked; A2 transcription starts right after Submit as one job for that submission (follows from A1); A3 no waiting for the due date and no scheduler. The team replied it may "first implement one of them or let the instructor select attempts"; configurable/multiple attempts are deferred to next week's meeting and are not designed. *Task 9.2 engineering defaults:* browser-called completion with server-side R2 verification; `POST /UploadMedia` as a working name (not a design path); camelCase JSON; no `/v1`; one flow for video and PDF via `kind`; proposed configurable limits (500 MB webm/mp4, 25 MB PDF) and cleanup timers with exact periods TBD; final-recording retention is out of scope. *Product/design questions for the team:* (1) recording per exam vs per question; (2) configurable/multiple attempts (deferred); (3) confirm `GET` -> `POST /UploadUrl` (recommended; the design and task title say `GET`). *Coordination item:* how task 3.1 stores upload-attempt state (persistent state required, separate table not mandated). *Ownership gap:* no task owns the Submit endpoint that finalizes the submission and enqueues transcription. *Implementation checks:* R2 presigning in FastAPI on Python Workers (task 1.3); re-check limits and timers against task 5.1 recordings.

## External confirmations needed

- Exact VT ARC model, credentials, structured-output support, quotas, retention, and availability.
- Whether transcripts or recordings sent to each vendor satisfy university privacy requirements.
- AssemblyAI URL-access pattern, file limits, diarization quality expectations, webhook versus polling flow, and retention/deletion settings.
- Cloudflare Python Workers support for the chosen backend dependencies and Supabase client approach.
- Canvas CSV column contract and a representative import fixture.
- Service budgets, quotas, rate limits, and expected class/concurrency scale.

## Product and data questions

- Is an exam one recording per question or one recording for the entire exam? (The merged schema stores one video per submission with no question link, so the task 9.2 contract uses one recording per exam; per-question recordings would need a schema change.)
- Are written reports optional per exam, per question, or always optional?
- Can a student pause, resume, or replace a submission after upload? (Task 9.2, 2026-10-07: students may resubmit before the deadline when `exams.allow_multiple_attempts` is true; upload completion does not lock. Pause/resume is not designed.)
- What states make up the submission/transcription/grading lifecycle?
- What score types and rubric scales are supported?
- Does the instructor alone finalize grades, or can a TA do so?
- How are grader disagreements calculated and resolved?
- Which feedback is visible to students, and when is it released?
- What is the retention/deletion policy for videos, reports, transcripts, prompts, model responses, and audit logs?
- How are consent, accessibility, accommodations, and failed recordings handled?

## Engineering questions

- Monorepo layout and package/dependency management.
- Local emulation strategy for Workers, Queues, R2, and Supabase.
- Database schema, row-level security, migrations, seed data, and transaction boundaries.
- API naming/versioning, error envelope, pagination, and OpenAPI ownership.
- Queue idempotency, retry limits, dead-letter handling, and reconciliation jobs.
- LLM response schema, prompt versioning, validation, timeout/fallback behavior, and auditability.
- Observability, secret management, environment separation, backups, and disaster recovery.
- Browser support matrix for recording, playback, mobile feedback, and speech recognition.
- Quantitative acceptance criteria for speed, transcription accuracy, evidence validity, accessibility, and grading consistency.

## Decision log template

When a question is resolved, add an entry here:

```text
YYYY-MM-DD — Decision title
Decision: What was chosen.
Reason: Why it was chosen.
Consequences: What must change or be accepted.
Supersedes: Earlier document/decision, if any.
```

## 2026-11-09 — Clear student upload controls without changing submission semantics

Decision: use large, labelled real buttons to open native file dialogs, keep selected filenames in the existing React selection state, and show the four required steps plus the next unmet requirement. Reason: Tailwind's reset left native choose-file controls visually weak; native inputs are reset after selection, so their empty text did not represent the retained valid file. Native dialog/validation handlers and upload/review/confirmation gating stay authoritative; no automatic upload or bypass is added.

Decision: keep this fix on its own main-based branch/worktree while publishing task 11.5 separately as PR #59. Append compact active/progress pointers and keep detailed fix memory in its own AI-only file to reduce conflicts between independent PRs. The user explicitly authorized a fix PR with screenshot comparison. Backend activation and changing required report/per-question contracts remain separate decisions; this UI fix does not resolve them.

## 2026-11-30 — Final-presentation structure

The user selected Group 6’s final-project structure to foreground completed functions and the tool stack. The previous request supplied the VIVA status deck as the visual reference and set a ten-minute talk limit.

## 2026-11-30 — Dev R2 per-question uploads

Applied the existing Terraform upload-header setting directly to the live recordings bucket at the user’s request. The discrepancy was blocking per-question uploads before R2 received the first clip.

## 2026-11-30 — Final talk opening

The user requested explicit problem statements and the main project goal in place of the overview and asked to remove Lessons learned from the final presentation.

## 2026-12-02 — Final demonstration and time limit

The user requested deployed-site screenshots for the demo and reserved two minutes of the ten-minute slot for the video. The slide timings allow 7:40 of speaking and a 20-second switching buffer. A historical R2 verification remains in the Q&A section, distinct from the current demonstration.

</details>
