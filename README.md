# VIVA

**Voice-Interactive Vetting System**

VIVA is a proposed web platform for creating, taking, and grading recorded oral examinations. It is designed to reduce the time instructors spend replaying recordings while keeping every rubric decision traceable to evidence from the student's response.

> **Current status:** Proposal and design phase. Terraform has imported the existing Supabase `VIVA` project and provisioned development Cloudflare Pages, Workers, Queues, and private R2 buckets. A cost audit confirmed Supabase Free/Nano, no Workers Paid subscription, and no deployed application or queue consumer. Cloudflare usage-budget alerts at $1, $5, and $10 are active; they warn but do not cap charges. See the [infrastructure cost controls](infra/terraform/README.md#minimum-cost-configuration-and-limits) and [current progress snapshot](memory-bank/progress.md).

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

Most technical choices are still provisional. Pages Direct Upload via future GitHub Actions is now selected; the backend framework remains unresolved because most project documentation specifies FastAPI, while one architecture section specifies Flask. These and other decisions are tracked in [decisions and open questions](memory-bank/decisions-and-open-questions.md).

## Repository structure

```text
VIVA/
├── docs/
│   ├── Capstone Project Proposal.pdf
│   └── VIVA_Design_doc.pdf
├── infra/
│   └── terraform/         # provisioned development infrastructure
├── memory-bank/
│   ├── README.md
│   ├── active-context.md
│   ├── architecture.md
│   ├── decisions-and-open-questions.md
│   ├── product-context.md
│   ├── progress.md
│   └── project-brief.md
├── LICENSE
└── README.md
```

## Documentation

- [Capstone Project Proposal](docs/Capstone%20Project%20Proposal.pdf)
- [VIVA Design Document](docs/VIVA_Design_doc.pdf)
- [Memory Bank](memory-bank/README.md) — durable project context and maintenance guidance
- [Active Context](memory-bank/active-context.md) — current focus, risks, and recommended next actions
- [Progress](memory-bank/progress.md) — evidence-based implementation status
- [Architecture](memory-bank/architecture.md) — intended components, data, APIs, and constraints
- [Terraform infrastructure](infra/terraform/README.md) — Cloudflare and Supabase resources, prerequisites, security notes, and pre-CI task tracker

## Getting started

There is currently no executable application. The [Terraform configuration](infra/terraform/README.md) manages provisioned development services but does not deploy an API or frontend. Its state is local and Git-ignored; do not run Terraform from a fresh clone until a shared state backend is configured or all resources are imported. Before application implementation begins, contributors should review the [memory bank](memory-bank/README.md), resolve the blocking architecture decisions, and define the initial API and data contracts. Build and test instructions should be added here as soon as the first runnable application scaffold is committed.

## Team

- Rahil Desai
- Cheng-Shun Chuang
- Wei-Ju Li
- Anil Kommineni

## License

This project is available under the [MIT License](LICENSE).
