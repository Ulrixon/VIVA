# Intended Architecture

## Implemented task9.5 boundary — 2026-10-26

StudentHome binds existing authenticated eligibility to a visibly mocked recording metadata adapter. Exact student real-exam routes recheck eligible published/no-submission records; explicit practice is separate and never an error fallback. Actor/exam/mode keys isolate the page. useExamRecorder wraps a subscribable native media lifecycle controller; page/controls share its latest RecordedExamTake (original File + MIME/bytes/duration/time/ephemeralURL) for later9.6. No recording persistence, upload credentials, R2/API writes or submission is introduced; existing Supabase Auth session storage is independent. Unmount/pagehide/visibility releases tracks/AudioContext/RAF/timers/URLs and stops late permission streams. These are implemented facts, not planned9.6/11.4 behavior.

This file summarizes the architecture proposed in the documents. Nothing here should be treated as implemented unless `progress.md` confirms it.

## Verified current-main architecture — 2026-10-21, `3cf3f48`

Main now includes Exams API PR #30, roster PR #27 and hosted-read report PR #31. React's actual `/student` My Exams GET adapter and create-only `/instructor` Builder POST adapter map to implemented backend `GET /Exams` and `POST /UploadAssignment`. FastAPI registers student/exams controllers in addition to PDF/settings/health/roster; controllers enforce account roles before parsing protected exam bodies, services validate returned identity/shape, repositories call server-only PostgREST RPCs. Shared `CodedHTTPException` preserves contract-coded errors across roster and exam APIs.

SQL13 `viva_student_exams_list` filters caller's eligible published course-student/active-roster exams and own active submission; SQL14–16 implement create/update/full-content reads with transactional audit, revision and content locks after submission. Instructor content reads include sample answers/rubrics and are not student-visible. `PUT /UpdateAssignment` edits exam/rubric definitions, not earned student grades. Main still lacks production grader/parser/speech, student-score save API and whole saved-Builder settings/PDF/roster UI integration; the reusable speech/confirmation and fifth PR preview belong to unmerged PR #29. Main has four review entries, ordinary production none.

Main CI/Worker deployment is verified, including path-history build962f68f public health and anonymous GET/Exams401, but does not install SQL. New hosted RPC signatures/grants and authenticated eligibility/write/reload acceptance are unverified in this refresh. Keep older missing-endpoint/doc statements historical, separate upstream roster read-only evidence from fresh public probes, and do not execute whole schema/seed/reset to resolve documentation. Current state must be rechecked from source/Git/CI/services, not inferred from this AI-only memory.

## Verified confirmation architecture — 2026-10-21, task 14.3

On existing speech branch/PR29, `lib/voiceCommandConfirmation.ts` validates and freezes UI-only proposals, exposes a stable subscribable lifecycle snapshot, guards proposal identity/context/repeated attempts and blocks uncertain contexts. `components/VoiceCommandPreview.tsx` bridges useSyncExternalStore, accessible explicit action/Confirm/Cancel, local invalid Dismiss, signature-keyed Cancel focus and global IME-safe Escape. Only explicit Confirm invokes the injected handler with the immutable reviewed snapshot; rendering/typing/cancellation/recognition do not. Async pending cannot be cancelled as if a remote request were undone; new/stale completion follows current context without silently retargeting the action. Local registry is not a durable server/idempotency mechanism; real owner must retain reconciliation across unmounts.

`preview/VoiceCommandConfirmationPreview.tsx` demonstrates sample objects with independent notes/score controls, delayed local success/rejection and an explicit synthetic context-revision reload on the existing speech route's `#voice-command-confirmation`. Native speech remains separate and opt-in; no parser or speech-driven actions. Uses existing speech preview flag with extended production marker guard, preserving all five independent review entries. Production App/auth/API client, backend/database/infra/workflows/dependencies are unchanged. Human integration boundaries are in `docs/frontend/speech-capture.md`; parser14.2, actual grader/save API and hosted persistence are pending. Local1,231-test and synthetic browser evidence do not establish those integrations.

## Verified current-main speech integration — 2026-10-19

`feat/task-14-1-push-to-talk` originally branched from `f21cee1` and now merges main `23590a4` / Builder PR #28. The authenticated instructor route/course reads and shared GET+POST client are preserved exactly from upstream; speech lifecycle/hold source is unchanged. Pages/Vite retain **five** independent PR-only flags/entries/guards/links: settings, roster, My Exams, Builder and speech. Screenshot/sample plugins stay gated by their own flags; normal builds exclude every demo/capture and no fake recognizer ships. Core speech architecture is described in the dated October 15 block below. Exam creation is not grading: production grader mounting and real microphone/provider verification remain pending. Merged local total is 1,159 tests. Human handoff: `docs/frontend/speech-capture.md`.

## Verified local speech architecture — 2026-10-15, task 14.1

`feat/push-to-talk-speech` starts from main `b6a9f14`, not task-8.4 PR #23. No production grader exists; user confirmed reusable/local-preview scope for now. `lib/speechRecognition.ts` owns standard/prefixed browser feature detection, fresh explicit-start sessions, replacing interim/final snapshots, cancellation/stale callbacks and bounded startup/finalization. Structural native types and a subscribable snapshot make lifecycle testable without mic/network dependencies. `hooks/useSpeechRecognition.ts` bridges useSyncExternalStore plus reusable StrictMode-safe focus/page/hidden/unmount cancellation.

`lib/pushToTalkHold.ts` owns one physical pointer/key gesture and the original session actions. `PushToTalkButton.tsx` receives hook controls rather than owning grading state; primary pointer capture and focused Space/Enter start, matching release stops, cancellation/lifecycle loss aborts. No recognition on click/mount/auto-retry. Privacy/status/errors plus plain final/interim text are visible. Parent keyboard draft/rubric/save remain independent; no command interpretation or score writes.

Separate `/previews/speech-capture/` uses the real hook/control and native browser recognition only after explicit hold. Typed notes/sample score/save are local React demonstration, not production grading or a proposed API. Node-only `VIVA_SPEECH_CAPTURE_PREVIEW` opts into built entry; normal artifacts exclude it, existing Pages workflow unchanged. Fake browser tests inject native-shaped recognizers only in the temporary test harness, not app source. Browser vendors may process audio remotely; synthetic/approved content notice required. No app audio recording/upload/storage, credentials, backend/SQL/cloud mutation or new dependency. Human integration/privacy/checklist: `docs/frontend/speech-capture.md`.

## Verified combined review architecture — 2026-10-15

Integration `09e5ea5` includes main `b6a9f14` in `feat/student-exam-list`, preserving merged task-7.5 code alongside the actual `/student` My Exams page. Draft PR #23 publishes only frontend review artifacts. Settings, roster-upload and exam-list sample entries retain independently tested Node flags/plugins/guards; four sample-only PNGs remain outside `public/` and are emitted only with the student-exams flag. Per-provider exclusion markers avoid false failures from other enabled previews sharing a fake hostname. Production continues to use existing Supabase sessions/exact authenticated GET, without mock fallback. No backend/schema/infra/dependency change or real `/Exams` endpoint is added. Public synthetic Pages screenshot URLs work for PR rendering from the private repo; no real data/credentials appear. Synthetic preview publication cannot prove server eligibility or settle Rahil/Anil's DTO agreement.

## Verified local branch structure — 2026-10-14, task 8.4

`feat/student-exam-list` starts from main `31af578` (signup/settings/upload/role guards merged). App's student route mounts `StudentHome` keyed by session user ID, then `StudentExamsPage`; instructor/admin and existing controls are unchanged. New read-only shared transport uses existing Supabase `getSession()` per request with identity equality, origin/path restriction, bearer header, no cookies/cache/redirects, sanitized failures and cancellation. `studentExamsApi.ts` requests exact uppercase `/Exams` with no client identity/query and validates a proposed identity-bound envelope before displaying rows. This does not implement backend eligibility.

Proposed `StudentExam` uses positive BIGINT string IDs, title, nullable offset `due_at`, `is_published: true`, and nullable own active submission with existing six processing states. Null becomes UI-only "Not submitted"; processing/approved labels do not unlock final Submit/feedback. Wrong identity/unpublished/malformed replies are errors, never silent empty lists. DTO exact keys/1,000-row cap remain provisional pending Rahil/Anil; lowercase `/exams?course_id=...` is a separate settings metadata route without submission state. Uppercase endpoint is absent; live anonymous routing probe 404, no authenticated hosted test.

`previews/student-exams/index.html` mounts a separate DOM entry using the real page and adapter with an injected synthetic GET provider. Frozen sample fixtures model active public profile, present student course enrollment, active exam roster and published exams; no nonexistent enrollment active field. Samples are not server authorization. Node-only `VIVA_STUDENT_EXAMS_PREVIEW` is independent of settings flag; conditional entries, PR workflow configuration and artifact guards keep both demos out of normal production. No new dependency or backend/SQL/infra change. Actual SDK/route browser checks use synthetic sessions/intercepted replies; full hosted two-account/empty acceptance remains pending. Human-facing contract/preview/coordination: `docs/api/student-exams.md`.

## Task 7.5 mock branch architecture — 2026-10-14

Local `feat/student-list-upload` starts from pulled main `e208e85` (settings PR #20 now merged). The user authorized provisional mocks. `StudentListUpload.tsx` is a reusable section with parent-owned saved roster/API/success boundary and keyed per-exam draft/read/upload session. Isolated CSV/types module supports a bounded provisional format; adapter revalidates and serializes one authenticated POST, sanitizes rejection/unknown errors and validates canonical responses. A separate helper guards the latest saved roster before parent updates; no optimistic deletes/metadata replacement. Reconciliation must persist outside the component in the future real Builder; outer remount alone cannot prove reload/rollback.

`previews/student-list/` + separate DOM entry mounts the actual component with synthetic per-exam fixtures and injected in-memory fetch responses, never real Auth/HTTP/storage. Sample CSVs and mock code are included only by `VIVA_STUDENT_LIST_PREVIEW=true`; PR Pages workflow enables it with the existing settings flag and checks both artifact guards. Normal App/role guards/backend/schema/dependencies stay unchanged; no mock surface is mounted in production. Rahil format/POST+PUT contract, real screen/backend persistence and hosted acceptance remain separate gates. Human instructions: `docs/api/student-list-upload.md` and frontend README; memory is AI-only continuity, not contract authority.

## Combined branch update — 2026-10-14

Main `d8c8186` incorporates role-route guards PR #21 and revised student upload contract PR #10. PR #20's second conflict resolution retains those sources/dependency resolutions/contract changes unchanged, correcting only root frontend engine metadata to Node 22.22+ required by locked react-router 8.4.0 (CI Node 24). The production root now uses BrowserRouter and account-role layout guards; its placeholder homes do not mount either exam control. The separate mock settings HTML/DOM entry does not mount App, BrowserRouter or Auth and remains PR-only. Client navigation cannot replace the existing backend course/assignment checks. Settings backend/SQL, shared CORS and private R2 binding are unchanged from the first resolution below; no hosted migration or independent backend release occurs here.

## Earlier combined branch update — 2026-10-13

Main `a73bffd` now contains merged PR #19. The PR #20 conflict resolution incorporates its unchanged upload modules, dependency lockfile, private R2 Wrangler binding and client helper while preserving the settings modules/RPC migration and mock preview. `app.py` registers both routers with one CORS union (GET/PUT/POST; Authorization/Content-Type/X-Filename; approved production/local/numbered-PR origins; no credential cookies). The two server-only repositories remain separate, with their own authorization/error semantics. Both frontend controls are unmounted; settings RPCs are unapplied. This integration is a feature-branch update, not a PR merge, release, or hosted upload/settings acceptance. Dated implementation snapshots below retain the earlier cloud/secret verification facts.

## Verified branch architecture — 2026-10-12, task 6.7 / PR #20

This dated section describes executable code on `feat/exam-settings-panel`, not a finalized team contract or hosted feature. The original architecture below is historical product intent.

- UI: `ExamSettingsPanel.tsx` is controlled by parent `{dueAtLocal,isPublished,graderIds}` state and canonical `savedValue`; it owns no network or saved business state. `examSettings.ts` validates calendar/time-zone/DST behavior, preserves unchanged timestamp/revision precision, and proposes snake-case fields. `examSettingsApi.ts` authenticates with the caller session token, validates returned snapshots/options, and does not retry uncertain writes. Real Builder mounting/shared whole-exam transaction remain pending.
- Backend: `app.py` registers `exam_settings.py`; `current_user` verifies Supabase Auth on each protected request. GET/PUT `/exams/{exam_id}/settings`, GET `/exams/{exam_id}/graders`, GET `/exams/{exam_id}` and GET `/exams?course_id=...` use BIGINT string IDs. `exam_settings_repository.py` sends only the server API key to PostgREST and injects actor ID from verified Auth, never client input; modern secret key is an `apikey` header, not a bearer token. No database-password/native-probe login is used by this feature.
- SQL: migration `20261012_exam_settings.sql` defines five `SECURITY INVOKER` RPCs with empty search path, qualified tables, and EXECUTE granted only to service_role. Active profile + current course enrollment are checked; co-instructors can write, account admin has no override; graders must be same-course active TAs/instructors. Settings/assignment replacement is atomic, with locks, validated whole selection, required expected revision and monotonic updated_at. Student reads require publication + active exam roster + course membership; TA reads need an exam assignment. Future submission scoring still needs submission-specific authorization.
- Review-only entry: `previews/exam-settings/index.html` mounts `src/preview/main.tsx` / preview component, directly reusing the real panel with synthetic React-memory fixtures. No Auth/API/storage IO. `VIVA_EXAM_SETTINGS_PREVIEW=true` is Node build configuration, not a browser credential; conditional Vite entry/PNG plugin + artifact guard keep it out of ordinary production builds. Pages workflow enables it only on PRs. Public preview is intentionally mock-only.
- CI: backend pytest, frontend Vitest, real local PostgreSQL/WASM tests, PR-only Pages upload. SQL test package is pinned DEV-only PGlite 0.5.9 (PG18.6); schema's PG15 target is not a verified hosted engine version. Single-connection tests do not prove concurrent lock timing. Current backend CD deploys code/health after merging backend changes to main but does not discover/apply `database/migrations`; `init_db.sh` also reads `supabase/migrations`, not this new directory.
- Runtime dependency: the backend needs a backend-only Worker Secret plus an approved installed RPC migration; absent credentials/RPCs fail closed with 503. No migration/backend release occurred for task 6.7. Built-in Worker Secret setup was verified in the separate earlier upload session; key values remain outside Git/memory. PR #19 upload code is not included on this branch.
- Human-facing instructions: root/component/database READMEs, `docs/api/exam-settings-contract.md`, `docs/previews/exam-settings.md`. Figma-derived geometry/tokens/type sizes are verified, with explicit native-control/system-font/out-of-scope differences. Synthetic browser screenshots are evidence, never an implementation substitute or student data.

## Verified implementation distinctions (2026-10-12)

- Main base `e722ef8` includes the React/TypeScript login, FastAPI Python Workers health/auth helpers, SQL schema, and automated test/deploy workflows. It is not the complete oral-exam application.
- Task 6.3 code is in open/unmerged PR #19: a reusable, unmounted attachment control POSTs a bounded raw PDF to `/exams/{exam_id}/documents`. Backend verifies Auth, active profile, and course instructor enrollment, validates the actual PDF, puts a new private R2 object, and records its key/details/uploader in `exam_documents` through server-only PostgREST access. This instructor flow is not the proposed direct student-video/report flow below.
- Wrangler declares `EXAM_DOCUMENTS_BUCKET` for `viva-dev-reports`; the task binding/code has not been deployed. Supabase key `viva_dev_api` is already configured separately as built-in per-Worker secret `SUPABASE_SECRET_KEY` (`secret_text`). It is encrypted Worker secret management, not account-level Cloudflare Secrets Store, public vars, frontend configuration, Terraform state, or a PostgreSQL password. Only names/placement are remembered, never values. Privileged service_role access bypasses RLS; backend authorization is mandatory.
- R2/Postgres writes are not one atomic transaction. Validate before writes; compensate confirmed failures; preserve the object and return 409 on uncertain DB outcomes. Local R2 tests and green CI are not a hosted attachment test. Builder integration, preview CORS, and a reviewed live synthetic fixture test are pending. Remaining recording/transcription/grading flows below are plans, not implemented by task 6.3.

## System components

| Area | Documented technology | Responsibility |
| --- | --- | --- |
| Frontend | React 19, TypeScript 5, Vite 7, Tailwind CSS 4, React Router 7 | Role-based UI and client state |
| Video UI | Video.js 8 | Playback, seeking to evidence, and playback-rate control |
| Backend API | Primarily FastAPI/Python 3.12 on Cloudflare Workers | Authorization, validation, business rules, and service orchestration |
| Authentication | Supabase Auth | Accounts, sessions, and roles |
| Relational data | Supabase PostgreSQL 15 | Users, courses, exams, submissions, transcripts, suggestions, scores, and audit data |
| Media storage | Cloudflare R2 | Student recordings and uploaded reports |
| Async processing | Cloudflare Queues plus a Python Worker | Retryable transcription jobs |
| Transcription | AssemblyAI `/v2/transcript`, `universal-3-pro`, speaker labels enabled | Timestamped transcription and diarization |
| Grading assistant | VT ARC LLM API; model not yet confirmed | Criterion-level evidence IDs, suggested score, and rationale |
| Voice input | Browser Web Speech API (`SpeechRecognition`) | Short grader commands with keyboard fallback |
| Export | Backend CSV module | Canvas-compatible final grade export |
| CI/CD | GitHub Actions and Wrangler 4 | Test pull requests and deploy merged code |

The design document also names pytest 8, Vitest 3, Playwright 1, Docker, Postman, Figma, and VS Code as development resources.

## Three-tier shape

- **Presentation:** one React/TypeScript web client with role-based views.
- **Application:** API services for authentication, assignments, submissions/media, grading, reporting, and export.
- **Data:** PostgreSQL for structured records and R2 for large binary files.
- **External services:** AssemblyAI, ARC LLM, and the browser speech API.

## Main runtime flow

1. The frontend authenticates the user and sends a session token with API requests.
2. The backend checks identity, role, input, and ownership.
3. The browser receives a short-lived upload URL and sends a recording directly to R2.
4. The backend verifies the uploaded object in R2 and stores submission metadata; a later submission/finalization step enqueues transcription. (Task 9.2, 2026-10-07: upload completion does not enqueue transcription; students may resubmit before the deadline; the finalization step has no owner yet.)
5. A queue worker sends the recording URL to AssemblyAI, stores numbered transcript segments, and updates processing status.
6. On grader request, the backend sends transcript segments, rubric criteria, and sample answers to the ARC LLM.
7. The citation checker verifies that returned segment IDs exist and belong to the current submission.
8. The grader reviews and finalizes criterion scores; actions are stored in the audit log.
9. Reporting queries aggregate results and generate a Canvas CSV after instructor approval.

## Conceptual data model

- Users
- Courses and memberships
- Exams
- Questions
- Rubric criteria and score levels
- Sample answers
- Submissions
- Uploaded reports/media metadata
- Transcript segments: segment ID, start, end, speaker, and text
- AI suggestions: criterion, proposed score, rationale, and cited segment IDs
- Scores and annotations: final decision, acceptance/override state, comments, and marked intervals
- Audit log: actor, action, target, timestamp, and grading duration

`database/viva_schema.sql` now defines relationships, constraints, deletion rules, profile creation, and RLS. IDs are BIGINT except Auth/user UUIDs; `exam_documents` stores private object keys and metadata. Many tables, including attachments, have RLS enabled without client policies; the task backend uses a privileged Data API key and explicit checks. This schema is not proof of implemented application workflows. Further migration strategy, retention, and workload-specific policies remain separate work.

## Proposed endpoint inventory

The documents use these conceptual endpoints:

- `POST /Login`
- `POST /UploadAssignment`
- `GET /Exams`
- `/UploadUrl` (design shows GET; team decided `POST /UploadUrl` for task 9.2 on 2026-10-07)
- `POST /UploadVideo` (Figure 4 and proposal: the browser's upload to R2 through the signed URL, not a backend endpoint)
- `POST /CompleteUpload` (named in the Roles document; task 9.2 completion endpoint that verifies the R2 object)
- `GET /ClassSubmissions`
- `GET /IndividualSubmission`
- `POST /SubmitScore`
- Reporting, analytics, preliminary-grading, approval, feedback, and Canvas-export endpoints are described but not named.

These names are proposals, not an implemented or finalized API contract.

## Non-negotiable design constraints

- Proposed large student media travels directly between browser and R2 using expiring URLs. Task 6.3 specifically sends bounded instructor PDFs through the authenticated backend and its R2 binding, as requested; it does not implement student presigning or submission finalization.
- Long-running transcription happens asynchronously and exposes processing/error state.
- Cloudflare Python Workers cannot rely on native media-processing binaries; the design sends accessible media URLs to the transcription service.
- All protected API operations require server-side authorization; client-side route guards are not sufficient.
- Cited evidence must be scoped to the same submission before an AI suggestion can be shown as supported.
- Voice features must degrade to complete keyboard functionality.
- Final grades require human approval.

## Planned verification layers

- Backend unit/integration tests, especially cross-submission citation rejection.
- Frontend unit tests, especially voice parsing and number homophones such as “for”/4 and “to”/2.
- End-to-end coverage from submission through Canvas export.
- Mock oral-exam recordings with known speaker ground truth.
- A synthetic class of roughly 60 students for list and dashboard scale.
- Mobile testing for student feedback.

## Known architecture conflict

Most of the proposal and design document specify **FastAPI on Cloudflare Workers**. Section 4.1 and Figure 1 instead label the server **Flask/Python**. On 2026-10-01, PR #5 merged the FastAPI/Python Workers health scaffold with Python >=3.13 and a verified manual deployment. This establishes the current implementation, not a completed feature API or a formal rewrite of the older design. Align the Flask references and validate future dependencies/database integration; see `decisions-and-open-questions.md`.
