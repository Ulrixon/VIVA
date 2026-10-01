# Active Context

Memory snapshot updated: 2026-10-01 (after the task 1.3 backend scaffold deploy). Live infrastructure last checked: 2026-09-29.

## Current phase

VIVA is in the **proposal and design phase with development infrastructure provisioned on `feat/cloud-infra`**. The existing Supabase project and seven Cloudflare resources were managed there. [PR #1](https://github.com/Ulrixon/VIVA/pull/1) (`chore/repository-foundation`: three component-folder scaffolds, a PR template, no tracked Terraform) was merged into `main` on 2026-09-29 as `19edef2`. Sprint 1 (2026-09-28 to 2026-10-11) is under way; the first application code, the frontend app shell (task 1.2), was merged into `main` via PR #2 on 2026-09-29 as `178146f`.

## Verified repository state

- All Terraform files remain on `feat/cloud-infra` for now; the older tracked `infra/terraform` scaffold was removed from `main` by PR #1 without deleting local, Git-ignored state. The user later confirmed a future infra PR should target `main` once all four acceptance gates pass, reversing the earlier permanent branch-only destination.
- `main` contains the task 1.2 frontend app shell, `backend/` and `worker/` README scaffolds, `.github/pull_request_template.md`, and an admin-only helper to create/verify branch protection. The backend and worker folders are still placeholders, not executable services, and there is no CI/CD.
- `memory-bank/` is for AI-session context only. `AGENTS.md` directs future AI sessions to read and maintain it; the root and component READMEs are human-facing.
- The root README describes the project, proposed architecture, repository layout, and current branch split.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- The `feat/cloud-infra` branch contains Terraform for two private Standard-class R2 buckets, one Pages Direct Upload project, two Worker records, two Queues, and the existing Supabase project. A normal Terraform plan on 2026-09-29 refreshed both providers and reported no changes. Supabase was Free/Nano with no add-ons at the prior cost audit; Cloudflare had no Workers Paid subscription. Account-wide $1, $5, and $10 usage-budget alerts were active but do not cap charges.
- The 2026-09-29 live audit found Supabase `ACTIVE_HEALTHY` in `us-east-2` and a read-only Management API SQL result for database `postgres` as `supabase_read_only_user`; this is not a native `psql` connection. The R2 recordings bucket was Standard/private, with `r2.dev` disabled, no custom domains, and an anonymous request to the disabled public URL returned HTTP 401. Pages `viva-dev` existed with zero deployments. Both Worker records had `deployed_on: null` and disabled subdomains; no usable Worker endpoint or GitHub Actions deploy job existed.
- On `main`: no executable backend or worker, database schema, automated test, or CI/CD workflow.
- On `main` (via PR #2): `frontend/` is a create-vite 9.2.1 `react-ts` app with React 19.3, Vite 8.3, TypeScript 6.0, oxlint, and Tailwind CSS 4.3 via `@tailwindcss/vite`, rendering a static `AppShell` (left nav, top bar, main area). No router, tests, auth, API calls, or deploy workflow.
- On 2026-09-29, GitHub read-back showed `main` requires a PR and one approval, dismisses stale approvals, requires another person to approve the last push, applies to admins, and disallows force pushes/deletion. A content-identical empty-commit direct push was rejected with `GH006` and “Changes must be made through a pull request”; remote `main` remained at `215e22b`.
- PR #1 was approved and merged on 2026-09-29 (`19edef2`); PR #2 was merged on 2026-09-29 (`178146f`), which is `origin/main` at this snapshot. On 2026-09-29 `main` reported `protected: true` with no required status checks; the working GitHub account has push but not admin rights, so it cannot add required checks.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

Sprint 1 work in this workspace is scoped by CLAUDE.md to Rahil Desai's tasks (1.2, 1.6, 4.1, 4.5, 5.3, 9.2). Task 1.2 was merged into `main` via PR #2 on 2026-09-29. Do not start another task without the user's approval. Infrastructure (owned by Cheng-Shun): do not open an infrastructure PR or mark all four infrastructure jobs done yet: the Pages/Worker endpoint/deploy-job criterion is unmet, and a native PostgreSQL client connection has not been shown. The user chose to wait for real app code, not deploy placeholders. Once the four criteria pass, target the infra PR to `main`; until then Terraform remains on `feat/cloud-infra`. Protect and migrate local Terraform state before team/CI use. Keep provisioned resource records distinct from deployed application code.

Sprint 1 task 9.2 (Rahil): the upload contract for `/UploadUrl` (`POST` recommended, pending team confirmation) and upload completion (`POST /UploadMedia`, a working name) is in `docs/api/upload-contract.md` on branch `feat/upload-url-contract` (worktree under `.claude/worktrees/`), in open [PR #3](https://github.com/Ulrixon/VIVA/pull/3) targeting `main`. It is design only. The 2026-09-29 revisions (pushed to PR #3) separate documented facts, task 9.2 engineering defaults, and MVP assumptions A1–A3 (Submit locks; transcription right after Submit, one job per submission; no deadline wait), and sort follow-ups into three product questions, one coordination item (task 3.1 upload-attempt storage), one ownership gap (Submit endpoint), and two implementation checks. Dependencies: 1.3, 1.11, 3.1, 4.2, 4.3, 4.5, and an unassigned queue worker. Ulrixon approved an earlier revision of PR #3 on 2026-09-29; `main` protection dismisses stale approvals, so the pushed revisions need re-approval. Next step: raise the three product questions at the next team meeting and get PR #3 re-approved; merge only when the user chooses.

Sprint 1 task 1.3 (FastAPI on Cloudflare Python Workers with `/health`): the user is working on it in this workspace. On 2026-10-01 the scaffold was committed locally on `feat/backend-health-worker` (`6eb54eb`, not pushed, no PR) and, with Cheng-Shun's approval, deployed with `pywrangler deploy` to `viva-dev-api`. The account's `workers.dev` subdomain `cchengshun.workers.dev` was registered by the user (dashboard default). Both acceptance criteria were verified live: `GET /health` returned 200 with version `6eb54eb`, and an unknown route returned JSON 404. Later on 2026-10-01 the branch added a backend pre-PR check (`backend/scripts/pre-pr-check.sh <task-id>`, per-task criteria in `backend/acceptance/task-<id>.sh`, `backend/scripts/deploy.sh`), enabled Workers Logs in `wrangler.jsonc`, and added a "Backend pre-PR check" section to the PR template. The user redeployed `d2c9b97` and the check passed every ❌-level item; ⚠️ startup time 3040 ms and latency (about 0.1–0.2 s warm instance vs 1–1.8 s new instance; network about 0.1 s). Commit `2e842aa` then changed the version to the last commit touching `backend/`, so it needs one more deploy and check run before the PR. Next steps: user deploys and reruns the check; then push and open a PR to `main` with the report; ask Cheng-Shun to run `terraform plan` (workers.dev and observability were changed through Wrangler); a GitHub Actions deploy job is not part of this task.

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
