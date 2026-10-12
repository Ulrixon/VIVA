# Intended Architecture

This file summarizes the architecture proposed in the documents. Nothing here should be treated as implemented unless `progress.md` confirms it.

## Verified branch architecture — 2026-10-12, task 6.7 / PR #20

This dated section describes executable code on `feat/exam-settings-panel`, not a finalized team contract or hosted feature. The original architecture below is historical product intent.

- UI: `ExamSettingsPanel.tsx` is controlled by parent `{dueAtLocal,isPublished,graderIds}` state and canonical `savedValue`; it owns no network or saved business state. `examSettings.ts` validates calendar/time-zone/DST behavior, preserves unchanged timestamp/revision precision, and proposes snake-case fields. `examSettingsApi.ts` authenticates with the caller session token, validates returned snapshots/options, and does not retry uncertain writes. Real Builder mounting/shared whole-exam transaction remain pending.
- Backend: `app.py` registers `exam_settings.py`; `current_user` verifies Supabase Auth on each protected request. GET/PUT `/exams/{exam_id}/settings`, GET `/exams/{exam_id}/graders`, GET `/exams/{exam_id}` and GET `/exams?course_id=...` use BIGINT string IDs. `exam_settings_repository.py` sends only the server API key to PostgREST and injects actor ID from verified Auth, never client input; modern secret key is an `apikey` header, not a bearer token. No database-password/native-probe login is used by this feature.
- SQL: migration `20261012_exam_settings.sql` defines five `SECURITY INVOKER` RPCs with empty search path, qualified tables, and EXECUTE granted only to service_role. Active profile + current course enrollment are checked; co-instructors can write, account admin has no override; graders must be same-course active TAs/instructors. Settings/assignment replacement is atomic, with locks, validated whole selection, required expected revision and monotonic updated_at. Student reads require publication + active exam roster + course membership; TA reads need an exam assignment. Future submission scoring still needs submission-specific authorization.
- Review-only entry: `previews/exam-settings/index.html` mounts `src/preview/main.tsx` / preview component, directly reusing the real panel with synthetic React-memory fixtures. No Auth/API/storage IO. `VIVA_EXAM_SETTINGS_PREVIEW=true` is Node build configuration, not a browser credential; conditional Vite entry/PNG plugin + artifact guard keep it out of ordinary production builds. Pages workflow enables it only on PRs. Public preview is intentionally mock-only.
- CI: backend pytest, frontend Vitest, real local PostgreSQL/WASM tests, PR-only Pages upload. SQL test package is pinned DEV-only PGlite 0.5.9 (PG18.6); schema's PG15 target is not a verified hosted engine version. Single-connection tests do not prove concurrent lock timing. Current backend CD deploys code/health after merging backend changes to main but does not discover/apply `database/migrations`; `init_db.sh` also reads `supabase/migrations`, not this new directory.
- Runtime dependency: the backend needs a backend-only Worker Secret plus an approved installed RPC migration; absent credentials/RPCs fail closed with 503. No migration/backend release occurred for task 6.7. Built-in Worker Secret setup was verified in the separate earlier upload session; key values remain outside Git/memory. PR #19 upload code is not included on this branch.
- Human-facing instructions: root/component/database READMEs, `docs/api/exam-settings-contract.md`, `docs/previews/exam-settings.md`. Figma-derived geometry/tokens/type sizes are verified, with explicit native-control/system-font/out-of-scope differences. Synthetic browser screenshots are evidence, never an implementation substitute or student data.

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
4. The backend stores submission metadata and enqueues transcription. (Task 9.2 MVP assumption: enqueue one job right after the student's Submit, not at each upload.)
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

Relationships, constraints, row-level security policies, migrations, retention rules, and deletion behavior are not yet designed in repository artifacts.

## Proposed endpoint inventory

The documents use these conceptual endpoints:

- `POST /Login`
- `POST /UploadAssignment`
- `GET /Exams`
- `GET /UploadUrl` (task 9.2 recommends `POST`, pending team confirmation)
- `POST /UploadVideo` (Figure 4 and proposal: the browser's upload to R2 through the signed URL, not a backend endpoint; the documents define no backend completion endpoint, and `/UploadMedia` is only the task 9.2 contract's working name)
- `GET /ClassSubmissions`
- `GET /IndividualSubmission`
- `POST /SubmitScore`
- Reporting, analytics, preliminary-grading, approval, feedback, and Canvas-export endpoints are described but not named.

These names are proposals, not an implemented or finalized API contract.

## Non-negotiable design constraints

- Large files travel directly between the browser and R2 using expiring URLs.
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
