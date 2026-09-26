# Active Context

Memory snapshot updated: 2026-09-26. Live infrastructure last checked: 2026-09-25.

## Current phase

VIVA is in the **proposal and design phase with development infrastructure provisioned**. The existing Supabase project is imported into Terraform state; Cloudflare Pages, Worker records, Queues, and private R2 buckets exist. Application implementation has not started in this repository.

## Verified repository state

- Earlier documentation and Terraform import work were pushed to `main`; current cloud-infrastructure work is on `feat/cloud-infra` and has been pushed to `origin/feat/cloud-infra`.
- This `memory-bank/` folder is reserved for AI-session context preservation, not human-facing project documentation. `AGENTS.md` tells future AI sessions to read and maintain it. The root README and `infra/terraform/README.md` carry the human-facing overview and infrastructure guidance.
- The root README now provides the project overview, planned workflow and MVP, proposed architecture, documentation links, and current infrastructure status.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- `infra/terraform/` manages two R2 buckets, one Pages Direct Upload project, two Worker records, two Queues, and the existing Supabase project. Terraform 1.16.4 applied seven Cloudflare creates and a subsequent refreshed plan reported no changes. Both R2 buckets were checked: managed `r2.dev` access is disabled and no custom domains exist.
- Cloudflare budget alerts at $1, $5, and $10 to `cchengshun@vt.edu` were created or confirmed through the API, then all read back without duplicates. They are outside Terraform because the provider lacks the dollar filter; they warn but do not cap charges.
- A live cost audit found Supabase Free/Nano with no selected add-ons; Cloudflare returned only a $0-base R2 subscription and no Workers Paid subscription. Both Queues have no producers/consumers and 24-hour retention; Pages has no deployments. R2 remains private and Standard-class (eligible for its free tier). The billable-usage API returned no rows at this snapshot, not a guarantee of future $0 cost.
- No frontend, backend, database schema, application dependency manifest, automated test, or CI/CD workflow is present.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

Protect and migrate the local Terraform state to an encrypted shared backend before team or CI use. Keep the account on its current minimum-cost tiers while implementing the frontend and backend code; review pricing before any upgrade or code deployment. Attach the Queue consumer only after its handler is tested. Its Terraform configuration caps future consumer concurrency at one, but this is not a total-usage cap. Keep the difference between provisioned resource records and deployed application code explicit.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; existing project ref is `mrfgptvywxcdxqyczxwh`; region is `us-east-2`. The Pages project URL is `https://viva-dev.pages.dev`, but no frontend deployment exists. The Worker records have no deployed code or routes, and the transcription Queue has no consumer. Never copy token values into this memory bank.

## Recommended next actions

These are recommendations inferred from the current state, not an approved schedule:

1. Migrate local Terraform state to an encrypted, access-controlled shared backend before others run Terraform.
2. Resolve the backend framework conflict: FastAPI versus Flask.
3. Confirm the MVP boundary for AI suggestions versus “auto grading.”
4. Confirm the ARC API model/access details and the privacy path for recordings and transcripts.
5. Define application roles and permissions, including whether admin and department-chair views exist in the MVP.
6. Turn the conceptual data model into a schema with ownership rules and migrations.
7. Define a versioned API contract and normalize the upload/submission endpoint flow.
8. Scaffold the frontend, backend/worker, local database, tests, and CI; deploy code to the provisioned resources.
9. Establish acceptance criteria and measurable targets for the core end-to-end slice.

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
- Cloudflare's budget alerts are daily, usage-only notifications; R2 overage can still be billed. Supabase Free quotas can restrict service. Before uploads/transcription are enabled, design per-upload limits, rate limits, authentication, and a retention policy.

## Handoff note

For the next AI session: read `decisions-and-open-questions.md` before implementation, verify this dated snapshot against current files and services, then update this file and `progress.md` after meaningful changes. Do not treat the memory bank itself as proof of live infrastructure state.
