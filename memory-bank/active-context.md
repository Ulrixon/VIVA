# Active Context

Memory snapshot updated: 2026-09-29. Live infrastructure last checked: 2026-09-25.

## Current phase

VIVA is in the **proposal and design phase with development infrastructure provisioned on `feat/cloud-infra`**. The existing Supabase project and seven Cloudflare resources were managed there. `chore/repository-foundation` is being prepared for a reviewed PR into `main`, with three component-folder scaffolds, a PR template, and no tracked Terraform. Application implementation has not started.

## Verified repository state

- The user explicitly chose to keep all Terraform files on `feat/cloud-infra`; the older tracked `infra/terraform` scaffold is being removed from `main` without deleting the local, Git-ignored state.
- The local PR branch now contains `frontend/`, `backend/`, and `worker/` README scaffolds, `.github/pull_request_template.md`, and an admin-only helper to create/verify the intended branch protection. These are placeholders and repository metadata, not executable application services or CI/CD. Remote `main` does not yet have them.
- `memory-bank/` is for AI-session context only. `AGENTS.md` directs future AI sessions to read and maintain it; the root and component READMEs are human-facing.
- The root README describes the project, proposed architecture, repository layout, and current branch split.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- The `feat/cloud-infra` branch contains Terraform for two private Standard-class R2 buckets, one Pages Direct Upload project, two Worker records, two Queues, and the existing Supabase project. A refreshed plan on 2026-09-25 reported no changes. Supabase was Free/Nano with no add-ons; Cloudflare had no Workers Paid subscription. Account-wide $1, $5, and $10 usage-budget alerts were active but do not cap charges.
- No executable frontend/backend/worker, database schema, application dependency manifest, automated test, or CI/CD workflow is present.
- GitHub `main` branch protection still needs a live read-back before claiming direct pushes are blocked and one approval is required.
- The scaffold commit is preserved on local `chore/repository-foundation`; local `main` has been realigned to `origin/main`. A 2026-09-29 read-only `git ls-remote` check and earlier direct push attempt failed because the VS Code Git credential socket was unavailable; neither was a protection-rule rejection. A connected GitHub integration or restored CLI login is required to publish, open a PR, configure the live rule, and demonstrate a blocked direct push. The user authorized requesting review from any existing collaborator, but a teammate must actually approve the PR; the AI cannot supply that approval.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

Finish the GitHub repository setup through a reviewed PR into `main`: preserve the component scaffolds and PR template, keep Terraform only on `feat/cloud-infra`, configure/read back branch protection requiring a PR and one teammate approval, and demonstrate a direct push rejected by GitHub. Then protect and migrate local Terraform state before team/CI use. Keep provisioned resource records distinct from deployed application code.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; existing project ref is `mrfgptvywxcdxqyczxwh`; region is `us-east-2`. The Pages project has no frontend deployment, the Worker records have no application code, and the Queue has no consumer. Never copy token values into this memory bank.

## Recommended next actions

These are recommendations inferred from the current state, not an approved schedule:

1. Resolve the backend framework conflict: FastAPI versus Flask.
2. Confirm the MVP boundary for AI suggestions versus “auto grading.”
3. Confirm the ARC API model/access details and the privacy path for recordings and transcripts.
4. Define application roles and permissions, including whether admin and department-chair views exist in the MVP.
5. Turn the conceptual data model into a schema with ownership rules and migrations.
6. Define a versioned API contract and normalize the upload/submission endpoint flow.
7. Implement the frontend, backend, and background worker within the new folder boundaries; add tests and CI when runnable code exists.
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

For the next AI session: read `decisions-and-open-questions.md`, verify this dated snapshot against current branches and GitHub settings, then update this file and `progress.md` after meaningful changes. Do not treat memory as proof of live repository protection or infrastructure state.
