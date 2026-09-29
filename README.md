# VIVA

**Voice-Interactive Vetting System**

VIVA is a proposed web platform for creating, taking, and grading recorded oral examinations. It is designed to reduce the time instructors spend replaying recordings while keeping every rubric decision traceable to evidence from the student's response.

> **Current status:** Sprint 1 foundations. The frontend contains an empty React app shell; the backend and background-worker folders are scaffolds, and there is no CI/CD. Development Cloudflare resources and the existing Supabase project are managed on `feat/cloud-infra`; Terraform is currently kept there. A later reviewed infrastructure PR may bring it to `main` only after the agreed acceptance criteria are met. The application has not been deployed.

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

Most technical choices are still provisional. Pages Direct Upload via future GitHub Actions is now selected; the backend framework remains unresolved because most project documentation specifies FastAPI, while one architecture section specifies Flask. Resolve that conflict and the other open architecture choices before implementation.

## Repository structure

```text
VIVA/
├── .github/
│   ├── configure-main-protection.mjs
│   └── pull_request_template.md
├── backend/             # API scaffold; no executable service yet
├── docs/
│   ├── Capstone Project Proposal.pdf
│   └── VIVA_Design_doc.pdf
├── frontend/            # React + Vite + Tailwind app shell
├── memory-bank/         # AI-session context preservation only
├── worker/              # transcription handler scaffold
├── AGENTS.md            # AI assistant memory-handling instructions
├── LICENSE
└── README.md
```

## Documentation

- [Capstone Project Proposal](docs/Capstone%20Project%20Proposal.pdf)
- [VIVA Design Document](docs/VIVA_Design_doc.pdf)
- [Upload API contract](docs/api/upload-contract.md) — proposed `/UploadUrl` and upload-completion contract (Sprint 1 task 9.2), awaiting team review

`memory-bank/` preserves context for future AI sessions only; it is not the project's human-facing documentation or a source of truth for current service state. The Terraform configuration and its setup guide currently live on the separate `feat/cloud-infra` branch. Its future PR to `main` is gated on verified Supabase database access, Terraform provider authentication, private R2 access denial, and a deployed Pages project plus real Worker endpoint used by deployment jobs. Placeholder deployments do not satisfy that gate.

## Getting started

The only runnable component so far is the frontend app shell; see [frontend/README.md](frontend/README.md) for prerequisites and `npm` commands. The backend and worker folders mark ownership boundaries, not implemented services. Before implementation, contributors should review the proposal and design document, resolve the blocking architecture decisions, and define the initial API and data contracts. Make changes on a feature branch and open a pull request to `main`; use the PR template to record verification and risks. Add build and test instructions for other components to their own READMEs as they become runnable.

The PR template does not enforce review by itself. As verified on 2026-09-29, GitHub protection for `main` requires a PR and one approving review, applies to admins, and rejects direct pushes. The repository-admin helper at `.github/configure-main-protection.mjs` can create the rule and supports a read-only `--check` mode; it uses a `GITHUB_TOKEN` or `GH_TOKEN` supplied securely through the environment and never stores it. Recheck the live rule before relying on this dated verification.

## Team

- Rahil Desai
- Cheng-Shun Chuang
- Wei-Ju Li
- Anil Kommineni

## License

This project is available under the [MIT License](LICENSE).
