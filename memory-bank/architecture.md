# Intended Architecture

This file summarizes the architecture proposed in the documents. Nothing here should be treated as implemented unless `progress.md` confirms it.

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

Relationships, constraints, row-level security policies, migrations, retention rules, and deletion behavior are not yet designed in repository artifacts.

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
