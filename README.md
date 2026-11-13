# VIVA

**Voice-Interactive Vetting System**

VIVA is a proposed web platform for creating, taking, and grading recorded oral examinations. It is designed to reduce the time instructors spend replaying recordings while keeping every rubric decision traceable to evidence from the student's response.

> **Grading workspace (tasks 11.4–11.6):** **Submissions → Review work** opens rubric definitions beside Video.js and the mapped transcript. Transcript rows support keyboard seeking, automatic playback highlighting and controllable following; video position and speed survive criterion selection and signed-link refresh. Normal instructor/assigned-TA routes consume authenticated APIs. See the [workspace guide](docs/frontend/grading-workspace.md) and [transcript synchronization demo](docs/frontend/transcript-synchronization.md). Hosted API/media prerequisites and a real-account walkthrough remain deployment checks.

> **Criterion evidence (task 11.7):** the workspace supports accepted-citation highlighting and navigation through a typed source. Production citation integration is pending the suggestion/checker read contract; normal routes do not use sample evidence. See the [development demo and behavior guide](docs/frontend/criterion-evidence-navigation.md).

> **Student recording and submission demo (tasks 9.5/9.6, 2026-10-28):** sign in as a student for camera/microphone selection, whole-exam or per-question videos, live transcript/typing, local draft save/reload, PDF report selection, upload progress/retry and explicit submission confirmation. The default upload service is mocked; confirmed demo receipts survive refresh on this device. Hosted R2/Postgres submission is not activated. See the [demo and integration guide](docs/frontend/exam-recording.md).

> **Instructor integration (2026-10-24):** **Exams → New Exam/Edit** includes task6.7 settings inside the Builder; task7.5 **Student List Upload** opens through the left sidebar at `/instructor/students`. The same navigation is available in the PR-only mock preview. Existing authenticated APIs, partial upload results, recovery and content/settings revision safeguards are retained alongside PR #32's rubric editor. See the [navigation guide](docs/frontend/instructor-exam-setup.md). No new backend/SQL/cloud resources, application-data writes or main merge are performed; PDF integration and hosted persistence acceptance remain separate.

> **Navigation update (2026-10-27):** the instructor sidebar stays on the left at every screen width and while scrolling; mobile uses compact **Exams / Students** links. Account information is in the top-right header, with **Sign out** only inside its dropdown. See the [original/updated screenshots](docs/previews/sidebar/README.md).

> **Task 14.3 update (2026-10-21):** [PR #29](https://github.com/Ulrixon/VIVA/pull/29) now also supplies a reusable voice-command confirmation panel on the task-14.1 branch. The [sample-command preview](https://pr-29.viva-dev.pages.dev/previews/speech-capture/#voice-command-confirmation) demonstrates Confirm-only dispatch, Cancel/Escape and failure recovery beside independent keyboard controls. Commands and grades are synthetic, in-memory examples; task 14.2 parsing, the real grader and backend persistence remain pending. See the [integration guide](docs/frontend/speech-capture.md); check the latest Pages deployment before relying on the new hosted section.

> **Repository status (2026-10-19):** this task-14.1 branch integrates current `main` `23590a4`, including My Exams at `/student`, the Exam Builder frontend at `/instructor` ([PR #28](https://github.com/Ulrixon/VIVA/pull/28)), signup/login and role routes, PDF/settings controls, student-list mocks, backend layers, schema, infrastructure and test/deploy workflows. The Builder's create-exam endpoint remains a proposed dependency; see its [contract](docs/api/exam-builder-contract.md). This branch adds reusable held push-to-talk capture with visible words, error handling, typed-input fallback and a [grader-input preview with browser captures](docs/frontend/speech-capture.md). Pages includes all five review screens only in PR artifacts, never ordinary main releases. A production grader is still absent; real microphone/provider acceptance and grader integration remain pending. Existing sample previews do not prove hosted eligibility or persistence. See the [student exams](docs/api/student-exams.md), [current GET /Exams contract](docs/api/exams-contract.md), [student-list](docs/api/student-list-upload.md), [PDF](docs/api/exam-document-upload.md), [settings](docs/api/exam-settings-contract.md) and [infrastructure](infra/terraform/README.md) handoffs. Backend deployment does not install SQL; billing alerts do not cap charges.

## Why VIVA?

A recorded oral exam cannot be skimmed like an essay. Graders must repeatedly seek through each recording, keep rubric notes separately, calculate a final score, and then re-enter it into Canvas. This becomes slow and difficult to audit across a full class.

VIVA brings that work into one evidence-centered workflow:

1. An instructor creates an exam with questions, rubric criteria, score levels, and sample answers.
2. A student records or uploads a response and attaches a written report when required.
3. The recording is transcribed into timestamped, speaker-labeled segments.
4. An AI assistant proposes criterion-level evidence, a score, and a short rationale.
5. A human grader reviews the cited evidence and accepts, overrides, or annotates every score.
6. Approved results feed student feedback, class analytics, and a Canvas-compatible CSV export.

## Design principles

- **Evidence before automation:** AI suggestions must point to stored transcript segments and exact recording times.
- **Human-in-the-loop grading:** AI output is advisory and never becomes a final grade without human review.
- **Traceable feedback:** Students and graders can connect a rubric decision to the relevant moment in a recording.
- **Accessible input:** Voice commands supplement, but never replace, complete keyboard controls.
- **Consistent experience:** Exam creation, submission, grading, and analytics share one dashboard structure.
- **Privacy-aware development:** Test data should use mock recordings and synthetic students rather than real education records.

## Planned MVP

- Role-based access for instructors, teaching assistants, and students
- Exam and rubric creation
- Recorded-response and written-report submission
- Direct media upload to object storage
- Asynchronous transcription with timestamps and speaker labels
- Evidence-linked AI grading suggestions with citation validation
- Voice and keyboard grading controls
- Human score approval, overrides, annotations, and an audit trail
- Student feedback and class-level analytics
- Canvas-compatible grade export

## Proposed architecture

| Layer | Proposed technology | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, Video.js | Role-based application views, recording, playback, and grading interactions |
| Backend | Python on Cloudflare Workers | Validation, authorization, business rules, and service orchestration |
| Authentication | Supabase Auth | Accounts, sessions, and roles |
| Database | Supabase PostgreSQL | Exams, rubrics, submissions, transcripts, scores, and audit records |
| Media storage | Cloudflare R2 | Recorded responses and uploaded reports |
| Background jobs | Cloudflare Queues | Retryable transcription processing |
| Transcription | AssemblyAI | Word-level timestamps and speaker diarization |
| AI assistance | VT ARC LLM API | Evidence retrieval, score suggestions, and rationales |
| Delivery | Cloudflare Pages, Wrangler, GitHub Actions | Hosting, testing, and deployment |

Most feature-level technical choices are still provisional. Pages Direct Upload via GitHub Actions is selected, and the backend uses FastAPI on Cloudflare Python Workers. Older Flask references in the design need alignment. Feature APIs require their own reviewed database migrations, authorization, and hosted acceptance checks.

## Repository structure

```text
VIVA/
├── .github/
│   ├── configure-main-protection.mjs
│   ├── pull_request_template.md
│   └── workflows/terraform-validation.yml # credential-free configuration checks
├── backend/             # FastAPI Worker, auth/upload/settings API, tests and deployment
├── database/            # schema, reviewed migration files, synthetic SQL tests
├── docs/
│   ├── Capstone Project Proposal.pdf
│   └── VIVA_Design_doc.pdf
├── infra/
│   └── terraform/         # provisioned development infrastructure
├── frontend/            # React auth/role routes, My Exams, PDF/settings/student-list controls
├── memory-bank/         # AI-session context preservation only
├── worker/              # transcription handler scaffold
├── AGENTS.md            # AI assistant memory-handling instructions
├── LICENSE
└── README.md
```

## Documentation

- [Capstone Project Proposal](docs/Capstone%20Project%20Proposal.pdf)
- [VIVA Design Document](docs/VIVA_Design_doc.pdf)
- [Terraform infrastructure](infra/terraform/README.md) — Cloudflare and Supabase resources, prerequisites, security notes, and pre-CI task tracker
- [Upload API contract](docs/api/upload-contract.md) — revised `/UploadUrl` and `/CompleteUpload` contract (Sprint 1 task 9.2, PR #10); student upload endpoints remain unimplemented
- [Exam Builder contract](docs/api/exam-builder-contract.md) — task 6.5 form at `/instructor` and the proposed `POST /UploadAssignment` request/response for Anil's task 6.4; includes a mock preview at `/previews/exam-builder/`
- [Exam settings contract](docs/api/exam-settings-contract.md) — task 6.7 controlled panel, proposed saved-exam API, permission rules, integration handoff, and pending release gates
- [Instructor exam documents](docs/api/exam-document-upload.md) — task 6.3 control/API, private R2 binding, exam permissions, configuration, tests, and pending acceptance
- [Student My Exams](docs/api/student-exams.md) — task 8.4 page, authenticated GET, provisional response/samples and pending real endpoint/account checks
- [My Exams review guide](docs/previews/student-exams.md) — hosted/local mock preview and four synthetic screenshots for [draft PR #23](https://github.com/Ulrixon/VIVA/pull/23)
- [Student-list upload](docs/api/student-list-upload.md) — task7.5 real instructor mount, reviewed partial roster responses and explicit reload/recovery; independent synthetic preview remains separate from hosted acceptance

`memory-bank/` preserves context for future AI sessions only; it is not human-facing documentation or a source of truth for current service state. Infrastructure and deployment workflows are on `main`; workflow existence is not proof that a new feature is integrated or live. The transcription folder remains a scaffold without a handler.

## Getting started

See [frontend/README.md](frontend/README.md), [backend/README.md](backend/README.md), and [database/README.md](database/README.md) for setup/tests. My Exams uses existing `GET /Exams`, without fallback samples. Settings and student-list controls are mounted on `/instructor` for saved exams; real operation requires configured existing RPCs/runtime keys and authorized sessions. PDF integration remains unmounted and requires the private R2 binding. `worker/` remains a scaffold. Review the API/role contracts, use a feature branch/PR, and document verification and hosted rollout limits; frontend/backend deployment does not install SQL.

The [Terraform configuration](infra/terraform/README.md) manages provisioned development services; Wrangler owns application releases and the API's endpoint/log settings. The infrastructure README documents manual Pages/API releases and the future CI/CD handoff. [Terraform validation CI](.github/workflows/terraform-validation.yml) checks formatting and configuration on relevant PRs and `main` pushes, without cloud credentials or state access. Terraform state is local and Git-ignored; do not plan or apply from a fresh clone until a shared state backend is configured or all resources are imported. Backend-disabled configuration validation is safe from a fresh clone.

The PR template does not enforce review by itself. As verified on 2026-09-29, GitHub protection for `main` requires a PR and one approving review, applies to admins, and rejects direct pushes. The repository-admin helper at `.github/configure-main-protection.mjs` can create the rule and supports a read-only `--check` mode; it uses a `GITHUB_TOKEN` or `GH_TOKEN` supplied securely through the environment and never stores it. Recheck the live rule before relying on this dated verification.

## Team

- Rahil Desai
- Cheng-Shun Chuang
- Wei-Ju Li
- Anil Kommineni

## License

This project is available under the [MIT License](LICENSE).
