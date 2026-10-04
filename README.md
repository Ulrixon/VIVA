# VIVA

**Voice-Interactive Vetting System**

VIVA is a proposed web platform for creating, taking, and grading recorded oral examinations. It is designed to reduce the time instructors spend replaying recordings while keeping every rubric decision traceable to evidence from the student's response.

> **Current status (2026-10-01):** Sprint 1 foundations. The development cloud foundation is provisioned, and the [React frontend shell](https://viva-dev.pages.dev) plus [FastAPI health backend](https://viva-dev-api.cchengshun.workers.dev/health) are manually deployed. Backend [PR #5](https://github.com/Ulrixon/VIVA/pull/5) is merged into `main`; `/health` returns build version `2e842aa`. Native PostgreSQL connectivity is verified through Supabase's session pooler. The exam application, transcription handler, and GitHub Actions deployments are not implemented. Infrastructure remains under review in [PR #4](https://github.com/Ulrixon/VIVA/pull/4). Cloudflare $1/$5/$10 alerts warn but do not cap charges. See the [infrastructure status and cost controls](infra/terraform/README.md).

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

Most feature-level technical choices are still provisional. Pages Direct Upload via future GitHub Actions is selected, and the current backend uses FastAPI on Cloudflare Python Workers. Older Flask references in the design need alignment; feature dependencies and database integration still need validation.

## Repository structure

```text
VIVA/
├── .github/
│   ├── configure-main-protection.mjs
│   ├── pull_request_template.md
│   └── workflows/terraform-validation.yml # credential-free configuration checks
├── backend/             # FastAPI health Worker, tests, manual deploy/check scripts
├── docs/
│   ├── Capstone Project Proposal.pdf
│   └── VIVA_Design_doc.pdf
├── infra/
│   └── terraform/         # provisioned development infrastructure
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
- [Terraform infrastructure](infra/terraform/README.md) — Cloudflare and Supabase resources, prerequisites, security notes, and pre-CI task tracker
- [Upload API contract](docs/api/upload-contract.md) — proposed `/UploadUrl` and upload-completion contract (Sprint 1 task 9.2), awaiting team review

`memory-bank/` preserves context for future AI sessions only; it is not human-facing documentation or a source of truth for current service state. This infrastructure guide currently exists on `feat/cloud-infra`, under review in PR #4. The frontend and reviewed backend are manually deployed, but no GitHub Actions deploy jobs exist; the agreed endpoint-used-by-deploy-jobs clause remains incomplete. The transcription Worker record is provisioned but undeployed.

## Getting started

The runnable components are the frontend app shell and backend health scaffold; see [frontend/README.md](frontend/README.md) and [backend/README.md](backend/README.md) for setup, tests, and manual deployment. `worker/` remains an ownership scaffold without a handler. Before implementing feature routes, contributors should review the proposal, design, and upload contract and resolve the remaining data/authorization decisions. Make changes on a feature branch and open a pull request to `main`; use the PR template to record verification and risks.

The [Terraform configuration](infra/terraform/README.md) manages provisioned development services; Wrangler owns application releases and the API's endpoint/log settings. The infrastructure README documents manual Pages/API releases and the future CI/CD handoff. [Terraform validation CI](.github/workflows/terraform-validation.yml) checks formatting and configuration on relevant PRs and `main` pushes, without cloud credentials or state access. Terraform state is local and Git-ignored; do not plan or apply from a fresh clone until a shared state backend is configured or all resources are imported. Backend-disabled configuration validation is safe from a fresh clone.

The PR template does not enforce review by itself. As verified on 2026-09-29, GitHub protection for `main` requires a PR and one approving review, applies to admins, and rejects direct pushes. The repository-admin helper at `.github/configure-main-protection.mjs` can create the rule and supports a read-only `--check` mode; it uses a `GITHUB_TOKEN` or `GH_TOKEN` supplied securely through the environment and never stores it. Recheck the live rule before relying on this dated verification.

## Team

- Rahil Desai
- Cheng-Shun Chuang
- Wei-Ju Li
- Anil Kommineni

## License

This project is available under the [MIT License](LICENSE).
