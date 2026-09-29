# Active Context

Memory snapshot updated: 2026-09-29 (after dedicated Postgres login creation). Live infrastructure last checked: 2026-09-29.

## Current phase

VIVA is in **Sprint 1 foundations with development infrastructure provisioned on `feat/cloud-infra`**. The existing Supabase project and seven Cloudflare resources are managed there. [PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged the repository scaffolds into `main`; [PR #2](https://github.com/Ulrixon/VIVA/pull/2) merged the React/Vite frontend shell. The current `origin/main` has been merged into `feat/cloud-infra` while preserving Terraform.

## Verified repository state

- All Terraform files remain on `feat/cloud-infra` for now; the older tracked `infra/terraform` scaffold was removed from `main` by PR #1 without deleting local, Git-ignored state. The user later confirmed a future infra PR should target `main` once all four acceptance gates pass, reversing the earlier permanent branch-only destination.
- `main` contains the frontend React/Vite app shell; `backend/` and `worker/` are README-only scaffolds. It also contains `.github/pull_request_template.md` and an admin-only helper to create/verify branch protection. There is no CI/CD workflow.
- `memory-bank/` is for AI-session context only. `AGENTS.md` directs future AI sessions to read and maintain it; the root and component READMEs are human-facing.
- The root README describes the project, proposed architecture, repository layout, and current branch split.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- The `feat/cloud-infra` branch contains Terraform for two private Standard-class R2 buckets, one Pages Direct Upload project, two Worker records, two Queues, and the existing Supabase project. A normal Terraform plan on 2026-09-29 refreshed both providers and reported no changes. Supabase was Free/Nano with no add-ons at the prior cost audit; Cloudflare had no Workers Paid subscription. Account-wide $1, $5, and $10 usage-budget alerts were active but do not cap charges.
- The 2026-09-29 live check found Supabase `ACTIVE_HEALTHY` in `us-east-2` and a read-only Management API SQL result for database `postgres` as `supabase_read_only_user`; this is not a native `psql` connection. The R2 recordings bucket was Standard/private, with `r2.dev` disabled, no custom domains, and an anonymous request to the disabled public URL returned HTTP 401. The real frontend shell was manually deployed to Pages `viva-dev`; the production URL and deployment URL returned HTTP 200 and the public bundle contained the expected VIVA text. Both Worker records still had `deployed_on: null` and disabled subdomains; no usable Worker endpoint or GitHub Actions deploy job existed.
- Later on 2026-09-29, `infra/terraform/provision-db-probe.py` created the `viva_native_probe` login through Management API SQL and connected using native `psycopg2` over the IPv4 session pooler. It returned database `postgres`, current user `viva_native_probe`, and TLS 1.3; the role has one-connection limit, default read-only transactions, no creation powers or table grants, and credentials are stored outside Git in a mode-0600 Linux-home file. A repeat run verified idempotence without rotation, and a subsequent Terraform plan reported no changes. Direct IPv6 returned `ENETUNREACH` from this workspace. `sslmode=require` encrypted the test but did not verify the server identity; the project SSL-enforcement setting was off and was not changed.
- The merged `frontend/` is a create-vite `react-ts` app with React 19, Vite 8, TypeScript 6, oxlint, and Tailwind CSS 4 via `@tailwindcss/vite`, rendering a static `AppShell` (left nav, top bar, main area). No router, tests, auth, API calls, or deploy workflow. There is no executable backend/worker, database schema, or automated test suite.
- On 2026-09-29, GitHub read-back showed `main` requires a PR and one approval, dismisses stale approvals, requires another person to approve the last push, applies to admins, and disallows force pushes/deletion. A content-identical empty-commit direct push was rejected with `GH006` and “Changes must be made through a pull request”; remote `main` remained at `215e22b`.
- PR #1 was approved and merged on 2026-09-29; PR #2 was also merged into `main` on 2026-09-29. On 2026-09-29 `main` reported `protected: true` with no required status checks; the working GitHub account has push but not admin rights, so it cannot add required checks.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

The real frontend shell is now manually deployed to the existing Pages Direct Upload project; this verifies static hosting only. The hosted database native-client gate is now verified through the session pooler, but the dedicated login is only for connection checks. Do not deploy a placeholder Worker; `backend/` and `worker/` contain no handler. The user still requires all four final infrastructure gates before opening an infra PR; a real Worker endpoint used by deploy jobs has not been shown. Protect and migrate local Terraform state before team/CI use; keep costs at current minimum tiers and the Queue consumer disabled until real code is tested.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; existing project ref is `mrfgptvywxcdxqyczxwh`; region is `us-east-2`. Pages serves the frontend shell at `https://viva-dev.pages.dev`; Worker records have no code and the Queue has no consumer. Never copy token values into this memory bank.

## Recommended next actions

These are recommendations inferred from the current state, not an approved schedule:

1. Migrate local Terraform state to an encrypted, access-controlled shared backend before others run Terraform.
2. Resolve the backend framework conflict: FastAPI versus Flask.
3. Confirm the MVP boundary for AI suggestions versus “auto grading.”
4. Confirm the ARC API model/access details and the privacy path for recordings and transcripts.
5. Define application roles and permissions, including whether admin and department-chair views exist in the MVP.
6. Turn the conceptual data model into a schema with ownership rules and migrations.
7. Define a versioned API contract and normalize the upload/submission endpoint flow.
8. Implement the backend/worker, local database, tests, and CI; deploy real code to the provisioned resources.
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

For the next AI session: read `decisions-and-open-questions.md`, verify this dated snapshot against current files, branches, GitHub settings, and live services, then update this file and `progress.md` after meaningful changes. Do not treat memory as proof of live repository protection or infrastructure state.
