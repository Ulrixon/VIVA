# Active Context

Snapshot date: 2026-09-25

## Current phase

VIVA is in the **proposal and design phase with an unapplied infrastructure scaffold**. The product concept, target architecture, primary workflows, sequence diagrams, and four principal UI mockups exist. Application implementation has not started in this repository.

## Verified repository state

- The documentation and memory bank were pushed to `main` in commit `9347cc2`; check Git history for newer work.
- The root README now provides the project overview, planned workflow and MVP, proposed architecture, documentation links, and current design-plus-unapplied-infrastructure status.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- `infra/terraform/` now defines development R2, Pages, Worker, Queue, and Supabase resources. Terraform 1.16.4 `validate` succeeded and the read-only plan showed 9 creates, 0 changes, and 0 destroys. Terraform has not been applied; no live infrastructure is confirmed.
- No frontend, backend, database schema, application dependency manifest, automated test, or CI/CD workflow is present.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

Validate and apply development infrastructure after working tokens are available, while keeping the difference between resource records and deployed application code explicit.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; Supabase region is `us-east-2`. On 2026-09-25, after token updates, the Cloudflare account and Pages/Workers/Queues list endpoints returned HTTP 200 with no `viva-dev` collisions, while R2 returned HTTP 403 / code `10042 NotEntitled`; the user needs to enable R2 in the dashboard. The updated Supabase value is not a Management API PAT and organization lookup returned HTTP 401; a `sbp_` PAT was requested. Never copy token values into this memory bank.

## Recommended next actions

These are recommendations inferred from the current state, not an approved schedule:

1. Resolve the backend framework conflict: FastAPI versus Flask.
2. Confirm the MVP boundary for AI suggestions versus “auto grading.”
3. Confirm the ARC API model/access details and the privacy path for recordings and transcripts.
4. Define application roles and permissions, including whether admin and department-chair views exist in the MVP.
5. Turn the conceptual data model into a schema with ownership rules and migrations.
6. Define a versioned API contract and normalize the upload/submission endpoint flow.
7. Choose a repository layout and scaffold the frontend, backend/worker, local database, tests, and CI.
8. Establish acceptance criteria and measurable targets for the core end-to-end slice.

## Suggested first vertical slice

A useful first implementation slice would be:

`authenticated instructor creates an exam -> authenticated student sees it -> student creates submission metadata -> instructor sees the submission`

This exercises roles, core relational data, validation, and frontend/backend integration without depending immediately on video processing or AI vendors. This sequence is a recommendation, not a documented team commitment.

## Risks to keep visible

- Student recordings and transcripts are education records; access, retention, deletion, and vendor data handling need explicit policies.
- FastAPI compatibility and dependency limits in Cloudflare's Python runtime need a proof of concept before the architecture is locked.
- Direct upload completion must be verified server-side; a client success message alone cannot prove the expected object exists.
- Transcription and diarization errors can attach rubric evidence to the wrong speaker.
- Prompt/model outputs must be treated as untrusted structured input.
- Browser speech recognition support is uneven.
- External quotas, pricing, uptime, retry behavior, and observability are not yet specified.

## Handoff note

Before beginning implementation, read `decisions-and-open-questions.md`. After any meaningful change, update this file with the current focus and update `progress.md` with evidence of what was completed.
