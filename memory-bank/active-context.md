# Active Context

Snapshot date: 2026-09-25

## Current phase

VIVA is in the **proposal and design phase with a partially applied infrastructure scaffold**. The existing Supabase project has been imported into Terraform state. Cloudflare resources have not been created. Application implementation has not started in this repository.

## Verified repository state

- The documentation and memory bank were pushed to `main` in commit `9347cc2`; check Git history for newer work.
- The root README now provides the project overview, planned workflow and MVP, proposed architecture, documentation links, and current infrastructure status.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- `infra/terraform/` defines development R2, Pages, Worker, and Queue resources and imports the existing Supabase project. Terraform 1.16.4 `validate` succeeded. The reviewed plan showed 1 import, 7 creates, 0 changes, and 0 destroys. Apply imported Supabase but every Cloudflare create returned HTTP 403. State contains only `supabase_project.viva`; live Cloudflare lists confirm no `viva-dev` resources.
- No frontend, backend, database schema, application dependency manifest, automated test, or CI/CD workflow is present.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

Replace the read-only Cloudflare account token with one that has scoped write permissions, then re-plan and apply the Cloudflare resources. Keep the difference between resource records and deployed application code explicit.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; existing project ref is `mrfgptvywxcdxqyczxwh`; region is `us-east-2`. Supabase PAT and R2 access now work. The current Cloudflare token is active but has only Read permissions for Pages, Workers Scripts, Queues, R2, and Notifications; all create attempts returned HTTP 403. A replacement token with write permissions was requested. The user also requested a $1 account-wide billing alert; alert implementation choice and recipient are pending. Never copy token values into this memory bank.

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
