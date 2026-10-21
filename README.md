# VIVA

**Voice-Interactive Vetting System**

VIVA is a proposed web platform for creating, taking, and grading recorded oral examinations. It is designed to reduce the time instructors spend replaying recordings while keeping every rubric decision traceable to evidence from the student's response.

> **Repository status (2026-10-15):** this task-8.4 branch integrates `main` `b6a9f14`, including signup ([PR #17](https://github.com/Ulrixon/VIVA/pull/17)), reusable PDF upload ([PR #19](https://github.com/Ulrixon/VIVA/pull/19)), proposed saved-exam settings ([PR #20](https://github.com/Ulrixon/VIVA/pull/20)), role routes, student-list mocks ([PR #22](https://github.com/Ulrixon/VIVA/pull/22)), Sprint 1 documentation ([PR #18](https://github.com/Ulrixon/VIVA/pull/18)), cloud foundation, schema and test/deploy workflows. **My Exams at `/student`** adds authenticated `GET /Exams`, titles/deadlines/submission states and loading/empty/retry UI. Its uppercase endpoint/response contract remains pending with Anil/Rahil; an October 14 unauthenticated routing probe returned 404. Student-list CSV/API details remain provisional, and review previews are mock-only, not hosted eligibility/persistence proof. Instructor/admin homes and the real Builder remain placeholders. Task 8.4 is published in **[draft PR #23](https://github.com/Ulrixon/VIVA/pull/23)** with a [hosted synthetic preview](https://pr-23.viva-dev.pages.dev/previews/student-exams/) and [four browser captures](docs/previews/student-exams.md), not merged into main. See the [student exams handoff](docs/api/student-exams.md), [student-list handoff](docs/api/student-list-upload.md), [PDF handoff](docs/api/exam-document-upload.md), [settings handoff](docs/api/exam-settings-contract.md), and [infrastructure guide](infra/terraform/README.md). Backend deployment does not apply SQL; billing alerts do not cap charges.

October 15 publication checks passed on code head `09e5ea5`: hosted backend/frontend tests, Pages deployment, responsive synthetic preview flows and screenshot checks. GitHub reported no merge conflict against `b6a9f14`; draft/protection restrictions still block merging. This documentation follow-up creates a newer head, whose CI/preview must be checked separately. Green preview checks do not complete the real endpoint or hosted student-account acceptance.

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
- [Student-list upload](docs/api/student-list-upload.md) — task 7.5 reusable control and provisional CSV/API mocks from merged [PR #22](https://github.com/Ulrixon/VIVA/pull/22); [earlier mock preview](https://pr-22.viva-dev.pages.dev/previews/student-list/) verified October 14, with Rahil/Builder integration gates still pending

`memory-bank/` preserves context for future AI sessions only; it is not human-facing documentation or a source of truth for current service state. Infrastructure and deployment workflows are on `main`; workflow existence is not proof that a new feature is integrated or live. The transcription folder remains a scaffold without a handler.

## Getting started

See [frontend/README.md](frontend/README.md), [backend/README.md](backend/README.md), and [database/README.md](database/README.md) for setup and tests. My Exams is mounted for signed-in students, but real lists require the agreed/deployed `GET /Exams`; failed requests never fall back to samples. PDF, settings and student-list controls are reusable, not mounted in an Exam Builder; student-list parsing/API remain provisional mocks, settings require a reviewed/applied RPC migration, and PDF uploads require backend credentials/private R2 binding. `worker/` remains an ownership scaffold without a handler. Before integrating feature routes, review the proposal, design, API contracts, and Roles and Permissions specification. Make changes on a feature branch and open a pull request to `main`; use the PR template to record verification and risks.

The [Terraform configuration](infra/terraform/README.md) manages provisioned development services; Wrangler owns application releases and the API's endpoint/log settings. The infrastructure README documents manual Pages/API releases and the future CI/CD handoff. [Terraform validation CI](.github/workflows/terraform-validation.yml) checks formatting and configuration on relevant PRs and `main` pushes, without cloud credentials or state access. Terraform state is local and Git-ignored; do not plan or apply from a fresh clone until a shared state backend is configured or all resources are imported. Backend-disabled configuration validation is safe from a fresh clone.

The PR template does not enforce review by itself. As verified on 2026-09-29, GitHub protection for `main` requires a PR and one approving review, applies to admins, and rejects direct pushes. The repository-admin helper at `.github/configure-main-protection.mjs` can create the rule and supports a read-only `--check` mode; it uses a `GITHUB_TOKEN` or `GH_TOKEN` supplied securely through the environment and never stores it. Recheck the live rule before relying on this dated verification.

## Team

- Rahil Desai
- Cheng-Shun Chuang
- Wei-Ju Li
- Anil Kommineni

## License

This project is available under the [MIT License](LICENSE).
