# Active Context

Memory snapshot updated: 2026-09-29. Live infrastructure last checked: 2026-09-29.

## Current phase

VIVA is in the **proposal and design phase with development infrastructure provisioned on `feat/cloud-infra`**. The existing Supabase project and seven Cloudflare resources were managed there. [PR #1](https://github.com/Ulrixon/VIVA/pull/1) proposes `chore/repository-foundation` for reviewed merge into `main`, with three component-folder scaffolds, a PR template, and no tracked Terraform. Application implementation has not started.

## Verified repository state

- All Terraform files remain on `feat/cloud-infra` for now; the older tracked `infra/terraform` scaffold is being removed from `main` by PR #1 without deleting local, Git-ignored state. The user later confirmed a future infra PR should target `main` once all four acceptance gates pass, reversing the earlier permanent branch-only destination.
- The published PR branch contains `frontend/`, `backend/`, and `worker/` README scaffolds, `.github/pull_request_template.md`, and an admin-only helper to create/verify branch protection. These are placeholders and repository metadata, not executable application services or CI/CD. Remote `main` does not yet have them because PR #1 is open.
- `memory-bank/` is for AI-session context only. `AGENTS.md` directs future AI sessions to read and maintain it; the root and component READMEs are human-facing.
- The root README describes the project, proposed architecture, repository layout, and current branch split.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- The `feat/cloud-infra` branch contains Terraform for two private Standard-class R2 buckets, one Pages Direct Upload project, two Worker records, two Queues, and the existing Supabase project. A normal Terraform plan on 2026-09-29 refreshed both providers and reported no changes. Supabase was Free/Nano with no add-ons at the prior cost audit; Cloudflare had no Workers Paid subscription. Account-wide $1, $5, and $10 usage-budget alerts were active but do not cap charges.
- The 2026-09-29 live audit found Supabase `ACTIVE_HEALTHY` in `us-east-2` and a read-only Management API SQL result for database `postgres` as `supabase_read_only_user`; this is not a native `psql` connection. The R2 recordings bucket was Standard/private, with `r2.dev` disabled, no custom domains, and an anonymous request to the disabled public URL returned HTTP 401. Pages `viva-dev` existed with zero deployments. Both Worker records had `deployed_on: null` and disabled subdomains; no usable Worker endpoint or GitHub Actions deploy job existed.
- No executable frontend/backend/worker, database schema, application dependency manifest, automated test, or CI/CD workflow is present.
- On 2026-09-29, GitHub read-back showed `main` requires a PR and one approval, dismisses stale approvals, requires another person to approve the last push, applies to admins, and disallows force pushes/deletion. A content-identical empty-commit direct push was rejected with `GH006` and “Changes must be made through a pull request”; remote `main` remained at `215e22b`.
- PR #1 is open with review requested from existing collaborator `rcdesai29`. GitHub reported `REVIEW_REQUIRED` and `BLOCKED` at the last check. A teammate must actually approve it; the AI cannot supply that approval. Local `main` remains aligned with `origin/main`.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

Sprint 1 task 9.2 (Rahil): the upload contract for `/UploadUrl` (`POST` recommended, pending team confirmation) and upload completion (`POST /UploadMedia`, a working name) is in `docs/api/upload-contract.md` on branch `feat/upload-url-contract` (worktree under `.claude/worktrees/`), in open [PR #3](https://github.com/Ulrixon/VIVA/pull/3) targeting `main`. It is design only. The 2026-09-29 revisions (pushed to PR #3) separate documented facts, task 9.2 engineering defaults, and MVP assumptions A1–A3 (Submit locks; transcription right after Submit, one job per submission; no deadline wait), and sort follow-ups into three product questions, one coordination item (task 3.1 upload-attempt storage), one ownership gap (Submit endpoint), and two implementation checks. Dependencies: 1.3, 1.11, 3.1, 4.2, 4.3, 4.5, and an unassigned queue worker. Ulrixon approved an earlier revision of PR #3 on 2026-09-29; `main` protection dismisses stale approvals, so the pushed revisions need re-approval. Next step: raise the three product questions at the next team meeting and get PR #3 re-approved; merge only when the user chooses.


Await a teammate review of PR #1, then merge it through the protected workflow and verify the resulting `main` tree. Do not open an infrastructure PR or mark all four infrastructure jobs done yet: the Pages/Worker endpoint/deploy-job criterion is unmet, and a native PostgreSQL client connection has not been shown. The user chose to wait for real app code, not deploy placeholders. Once the four criteria pass, target the infra PR to `main`; until then Terraform remains on `feat/cloud-infra`. Protect and migrate local Terraform state before team/CI use. Keep provisioned resource records distinct from deployed application code.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; existing project ref is `mrfgptvywxcdxqyczxwh`; region is `us-east-2`. The Pages project has no frontend deployment, the Worker records have no application code, and the Queue has no consumer. Never copy token values into this memory bank.

## Recommended next actions

These are recommendations inferred from the current state, not an approved schedule:

1. Resolve the backend framework conflict: FastAPI versus Flask.
2. Confirm the MVP boundary for AI suggestions versus “auto grading.”
3. Confirm the ARC API model/access details and the privacy path for recordings and transcripts.
4. Define application roles and permissions, including whether admin and department-chair views exist in the MVP.
5. Turn the conceptual data model into a schema with ownership rules and migrations.
6. Resolve the task 9.2 product questions (recording granularity, attempts, `GET` vs `POST /UploadUrl`), assign the Submit endpoint, and align the other API contracts with it.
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
