# Active Context

Memory snapshot updated: 2026-09-30 (cloud-services PR #4 opened). Live infrastructure last checked: 2026-09-29; GitHub branches, collaborators, and review requests checked: 2026-09-30.

## Current phase

VIVA is in **Sprint 1 foundations with development infrastructure provisioned on `feat/cloud-infra`**. Sprint 1 runs from 2026-09-28 to 2026-10-11. The existing Supabase project and seven Cloudflare resources are managed on the infrastructure branch. [PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged the repository scaffolds into `main`; [PR #2](https://github.com/Ulrixon/VIVA/pull/2) merged the React/Vite frontend shell. [PR #3](https://github.com/Ulrixon/VIVA/pull/3) merged the proposed upload contract; fetched `origin/main` is `e1ab973` and was synchronized into `feat/cloud-infra` by merge commit `9ebc092`, preserving Terraform and the upload contract. [Cloud-services PR #4](https://github.com/Ulrixon/VIVA/pull/4) is open to `main` for teammate review.

## Verified repository state

- All Terraform files remain on `feat/cloud-infra` for now; the older tracked `infra/terraform` scaffold was removed from `main` by PR #1 without deleting local, Git-ignored state. The user selected `main` as the eventual PR base, then on 2026-09-30 explicitly requested opening the cloud-services PR now with teammate reviews even though the Worker/deploy-job criterion is incomplete.
- `main` contains the frontend React/Vite app shell; `backend/` and `worker/` are README-only scaffolds. It also contains `.github/pull_request_template.md` and an admin-only helper to create/verify branch protection. There is no CI/CD workflow.
- `main` now also contains `docs/api/upload-contract.md`, merged through PR #3; it is a proposed design, not executable upload code.
- `memory-bank/` is for AI-session context only. `AGENTS.md` directs future AI sessions to read and maintain it; the root and component READMEs are human-facing.
- The root README describes the project, proposed architecture, repository layout, and current branch split.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- The `feat/cloud-infra` branch contains Terraform for two private Standard-class R2 buckets, one Pages Direct Upload project, two Worker records, two Queues, and the existing Supabase project. A normal Terraform plan on 2026-09-29 refreshed both providers and reported no changes. Supabase was Free/Nano with no add-ons at the prior cost audit; Cloudflare had no Workers Paid subscription. Account-wide $1, $5, and $10 usage-budget alerts were active but do not cap charges.
- The 2026-09-29 live check found Supabase `ACTIVE_HEALTHY` in `us-east-2` and a read-only Management API SQL result for database `postgres` as `supabase_read_only_user`; this is not a native `psql` connection. The R2 recordings bucket was Standard/private, with `r2.dev` disabled, no custom domains, and an anonymous request to the disabled public URL returned HTTP 401. The real frontend shell was manually deployed to Pages `viva-dev`; the production URL and deployment URL returned HTTP 200 and the public bundle contained the expected VIVA text. Both Worker records still had `deployed_on: null` and disabled subdomains; no usable Worker endpoint or GitHub Actions deploy job existed.
- Later on 2026-09-29, `infra/terraform/provision-db-probe.py` created the `viva_native_probe` login through Management API SQL and connected using native `psycopg2` over the IPv4 session pooler. It returned database `postgres`, current user `viva_native_probe`, and TLS 1.3; the role has one-connection limit, default read-only transactions, no creation powers or table grants, and credentials are stored outside Git in a mode-0600 Linux-home file. A repeat run verified idempotence without rotation, and a subsequent Terraform plan reported no changes. Direct IPv6 returned `ENETUNREACH` from this workspace. `sslmode=require` encrypted the test but did not verify the server identity; the project SSL-enforcement setting was off and was not changed.
- The merged `frontend/` is a create-vite 9.2.1 `react-ts` app with React 19.3, Vite 8.3, TypeScript 6.0, oxlint, and Tailwind CSS 4.3 via `@tailwindcss/vite`, rendering a static `AppShell` (left nav, top bar, main area). No router, tests, auth, API calls, or deploy workflow. There is no executable backend/worker, database schema, or automated test suite.
- On 2026-09-29, GitHub read-back showed `main` requires a PR and one approval, dismisses stale approvals, requires another person to approve the last push, applies to admins, and disallows force pushes/deletion. A content-identical empty-commit direct push was rejected with `GH006` and “Changes must be made through a pull request”; remote `main` remained at `215e22b`.
- PRs #1, #2, and #3 have merged into `main`. On 2026-09-29 `main` reported `protected: true` with no required status checks. On 2026-09-30 GitHub identified the working account as `Ulrixon` with admin/push access, superseding the older no-admin snapshot; eligible teammate reviewers are `WeiJuLi`, `rcdesai29`, and `anilkommi`, each with write access.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

The user requested a cloud-services PR to `main` now and reviews from other collaborators on 2026-09-30. [PR #4](https://github.com/Ulrixon/VIVA/pull/4) is open, non-draft, and unmerged; GitHub confirmed review requests for `WeiJuLi`, `rcdesai29`, and `anilkommi`. This is review of existing services and handoff, not a claim that all four infrastructure tasks are complete. The real frontend shell is manually deployed; native database connectivity is verified through the pooler, using a connection-check-only login. A real Worker endpoint used by deploy jobs is still missing. No cloud changes were run for opening this PR. Do not deploy placeholder code or enable the Queue consumer. Protect and migrate local Terraform state before team/CI use; keep costs at current minimum tiers.

Sprint 1 task 9.2 (Rahil): the upload contract for `/UploadUrl` (`POST` recommended, pending team confirmation) and upload completion (`POST /UploadMedia`, a working name) is now on `main` through merged [PR #3](https://github.com/Ulrixon/VIVA/pull/3). It is design only. Its revisions separate documented facts, engineering defaults, and MVP assumptions A1–A3 (Submit locks; transcription right after Submit, one job per submission; no deadline wait), and sort follow-ups into three product questions, one coordination item (task 3.1 upload-attempt storage), one ownership gap (Submit endpoint), and two implementation checks. Dependencies: 1.3, 1.11, 3.1, 4.2, 4.3, 4.5, and an unassigned queue worker. Next step: raise the product questions at the team meeting and coordinate implementation ownership, not request re-approval of the already merged PR.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; existing project ref is `mrfgptvywxcdxqyczxwh`; region is `us-east-2`. Pages serves the frontend shell at `https://viva-dev.pages.dev`; Worker records have no code and the Queue has no consumer. Never copy token values into this memory bank.

## Recommended next actions

These are recommendations inferred from the current state, not an approved schedule:

1. Migrate local Terraform state to an encrypted, access-controlled shared backend before others run Terraform.
2. Resolve the backend framework conflict: FastAPI versus Flask.
3. Confirm the MVP boundary for AI suggestions versus “auto grading.”
4. Confirm the ARC API model/access details and the privacy path for recordings and transcripts.
5. Define application roles and permissions, including whether admin and department-chair views exist in the MVP.
6. Turn the conceptual data model into a schema with ownership rules and migrations.
7. Resolve the task 9.2 product questions (recording granularity, attempts, `GET` vs `POST /UploadUrl`), assign the Submit endpoint, and align the other API contracts with it.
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
