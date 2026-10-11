# Active Context

Memory snapshot updated: 2026-10-10 (task 4.5 backend auth dependencies on `feat/auth-middleware`; `origin/main` facts refreshed). Live Pages/API/R2/Queues/Supabase, native database connection, and billing alerts were last checked 2026-10-01 and not rechecked on 2026-10-10.

## Update 2026-10-10

- `origin/main` was at `ec8982a` on 2026-10-10. PR #7 added `docs/Roles and Permissions.pdf`, the current authentication and authorization specification.
- Task 4.5 (backend auth dependencies) was merged on 2026-10-11 via [PR #16](https://github.com/Ulrixon/VIVA/pull/16) as `e722ef8`; its backend deploy run succeeded (test, deploy, smoke-check `viva-dev-api`). Design: `docs/superpowers/specs/2026-10-10-auth-middleware-design.md`. `backend/src/auth.py` has `current_user` (verifies the bearer token by calling Supabase `GET /auth/v1/user`) and `require_account_role(*roles)`. No route uses them yet. Verified 2026-10-10: `uv run pytest -v` in `backend/` passed 30 tests (28 in `tests/test_auth.py`); a temporary uncommitted protected route under `uv run pywrangler dev` returned 401 with no token, 401 with a fake bearer token (through the real Supabase call, so `httpx` and outbound fetch work in the local Workers runtime), and 200 from `/health`. The temporary route was reverted. Local `pywrangler dev` only; the deployed Worker was not tested.
- Verified 2026-10-10: the Supabase project signs access tokens with ES256 (public JWKS fetched; a project member confirmed the dashboard shows ECC P-256 as the current key). Not verified: access-token expiry; 3600 s (the Supabase default) is assumed.
- Task 4.5 adds `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (both public) to `backend/wrangler.jsonc` `vars` and moves `httpx` to runtime dependencies. Merging it to `main` will deploy `viva-dev-api`.

## Update 2026-10-10 (task 4.1 signup)

- Task 4.1 (Rahil) is implemented on branch `feat/signup-passcode` (from `origin/main` `4bc75ed`, after login PR #15 merged); pushed, PR #17 open (2026-10-10), Wei-Ju Li requested as reviewer. CI on `569dd39`: Frontend tests, Backend pytest, and the `pr-17` Pages preview deploy passed; "Tests before production deploy" is skipped on pull requests by design. Process doc: `docs/auth/signup-process.md`.
- Frontend only: `SignupPage` uses `supabase.auth.signUp`, `verifyOtp({ type: 'signup' })`, and `resend`; `App.tsx` switches login/signup; `LoginPage` links to signup. VT-only and student-only rules rely on the existing `users.email` CHECK and `handle_new_user` trigger.
- Verified 2026-10-10: `npm run lint`, `npm test` (25 tests), `npm run build` passed; full flow checked by hand against local Supabase (CLI 2.120.0, local `config.toml` with confirmations on and a `{{ .Token }}` template), including wrong code, resend, re-signup, and sign-out. Direct API calls showed a non-vt.edu signup rejected by `users_email_check` with no account created, and client-sent `role: instructor` ignored.
- Hosted Supabase (seen in the dashboard by Rahil, 2026-10-10): Confirm email is on; the Confirm signup template cannot be edited without custom SMTP, so hosted signups still get the default link email. Dependency: custom SMTP plus the code template; owner and provider undecided. SMTP status 2026-10-10: not set up; Rahil has a message drafted asking the team to pick a provider (Resend, Brevo, shared Gmail app password, or VT mail) and an owner, with no reply recorded. Until then `SignupPage.tsx` tells users to click the link if the email has one (marked `shortcut:`); remove that sentence once the template has `{{ .Token }}`. Provider free-tier and sender/domain rules were not verified.

## Current phase

VIVA is in **Sprint 1 foundations; the development infrastructure (PR #4, `7211507`), SQL schema (PR #7), backend deploy-on-merge (PR #8), pytest on PRs (PR #9), and frontend test/deploy pipeline (PRs #12–#14) are merged into `main` (`ec8982a` on 2026-10-10)**. Sprint 1 runs from 2026-09-28 to 2026-10-11. Earlier merges: [PR #1](https://github.com/Ulrixon/VIVA/pull/1) repository scaffolds, [PR #2](https://github.com/Ulrixon/VIVA/pull/2) the frontend shell, [PR #3](https://github.com/Ulrixon/VIVA/pull/3) the proposed upload contract, and [PR #5](https://github.com/Ulrixon/VIVA/pull/5) the FastAPI health scaffold (`f98f06f`). Local Terraform state is Git-ignored and must be preserved; it has not been migrated to a shared backend as far as this memory knows.

## Verified repository state

- As of 2026-10-10, Terraform is on `main` (PR #4, `7211507`). The older tracked `infra/terraform` scaffold was removed from `main` by PR #1 without deleting local, Git-ignored state. Older history: the 2026-09-30 decision to open the cloud-services PR before the Worker/deploy-job criterion was complete.
- `main` (2026-10-10) contains the frontend React/Vite app shell, a FastAPI Python Worker with `/health`, pytest tests, Wrangler configuration, manual deploy and pre-PR check scripts, `database/viva_schema.sql`, and five workflows: backend-deploy (deploys `viva-dev-api` on merges changing `backend/**`, PR #8), backend-tests (pytest on PRs, PR #9), deploy-frontend and frontend-tests (PRs #12–#14), and terraform-validation. `worker/` is still README-only. The PR template includes a backend check-report section. Hosted run results of these workflows were not checked.
- From PR #4 (now on `main`), `.github/workflows/terraform-validation.yml` adds credential-free configuration CI for relevant PRs to `main`, relevant `main` pushes, and manual dispatch after the default-branch merge. SHA-pinned actions and Terraform 1.16.4 run `fmt`, backend-disabled readonly `init`, and `validate` with `contents: read`, a ten-minute timeout, and cancellation of superseded runs. Those commands passed in a clean temporary checkout with cloud credentials unset. This is not cloud authentication, plan/apply, or deployment CI; branch protection was not changed. Check the live PR for GitHub-run results before asserting them.
- `main` now also contains `docs/api/upload-contract.md`, merged through PR #3; it is a proposed design, not executable upload code.
- `memory-bank/` is for AI-session context only. `AGENTS.md` directs future AI sessions to read and maintain it; the root and component READMEs are human-facing.
- The root README describes the project, proposed architecture, repository layout, and current branch split.
- The repository-level `.gitignore` covers the planned Python, React/TypeScript, Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest, and Playwright workflows while keeping lockfiles, migrations, configuration, and example environment files trackable.
- The Terraform configuration (PR #4, now on `main`) contains Terraform for two private Standard-class R2 buckets, one Pages Direct Upload project, two Worker records, two Queues, and the existing Supabase project. A normal Terraform plan on 2026-09-29 refreshed both providers and reported no changes. Supabase was Free/Nano with no add-ons at the prior cost audit; Cloudflare had no Workers Paid subscription. Account-wide $1, $5, and $10 usage-budget alerts were active but do not cap charges.
- The 2026-09-29 live check found Supabase `ACTIVE_HEALTHY` in `us-east-2` and a read-only Management API SQL result for database `postgres` as `supabase_read_only_user`; this is not a native `psql` connection. The R2 recordings bucket was Standard/private, with `r2.dev` disabled, no custom domains, and an anonymous request to the disabled public URL returned HTTP 401. The real frontend shell was manually deployed to Pages `viva-dev`; the production URL and deployment URL returned HTTP 200 and the public bundle contained the expected VIVA text. Both Worker records still had `deployed_on: null` and disabled subdomains; no usable Worker endpoint or GitHub Actions deploy job existed.
- Later on 2026-09-29, `infra/terraform/provision-db-probe.py` created the `viva_native_probe` login through Management API SQL and connected using native `psycopg2` over the IPv4 session pooler. It returned database `postgres`, current user `viva_native_probe`, and TLS 1.3; the role has one-connection limit, default read-only transactions, no creation powers or table grants, and credentials are stored outside Git in a mode-0600 Linux-home file. A repeat run verified idempotence without rotation, and a subsequent Terraform plan reported no changes. Direct IPv6 returned `ENETUNREACH` from this workspace. `sslmode=require` encrypted the test but did not verify the server identity; the project SSL-enforcement setting was off and was not changed.
- The merged `frontend/` is a create-vite 9.2.1 `react-ts` app with React 19.3, Vite 8.3, TypeScript 6.0, oxlint, and Tailwind CSS 4.3 via `@tailwindcss/vite`, rendering a static `AppShell` (left nav, top bar, main area). As of 2026-10-10, `main` also has frontend-tests and deploy-frontend workflows (PRs #12–#14) and the SQL schema (PR #7); the frontend has no router, auth, or API calls that this memory has verified. The backend on `main` has health/404 tests and, on local `feat/auth-middleware`, auth dependencies (task 4.5), but no feature API or database integration, and there is no transcription handler. Hosted workflow runs were not checked.
- On 2026-10-01, Pages returned HTTP 200; `viva-dev-api` had a deployment and enabled subdomain, `/health` returned HTTP 200 with version `2e842aa`, and an unknown route returned JSON HTTP 404. Supabase was `ACTIVE_HEALTHY`, the existing native probe login succeeded over TLS 1.3, both R2 buckets had disabled managed domains and no custom domains, and an anonymous recordings-object request returned 401. Both Queues had zero producers/consumers; the transcription Worker remained undeployed. The $1/$5/$10 budget alerts were enabled.
- A normal Terraform plan initially proposed disabling the API's subdomain/preview URLs and logs because provider defaults conflicted with Wrangler. The API record now ignores changes to `subdomain` and `observability`, leaving those settings to checked-in backend Wrangler configuration. A subsequent plan reported no changes; formatting and validation passed. No apply or deployment was run for this PR update.
- On 2026-09-29, GitHub read-back showed `main` requires a PR and one approval, dismisses stale approvals, requires another person to approve the last push, applies to admins, and disallows force pushes/deletion. A content-identical empty-commit direct push was rejected with `GH006` and “Changes must be made through a pull request”; remote `main` remained at `215e22b`.
- PRs #1, #2, and #3 have merged into `main`. On 2026-09-29 `main` reported `protected: true` with no required status checks. On 2026-09-30 GitHub identified the working account as `Ulrixon` with admin/push access, superseding the older no-admin snapshot; eligible teammate reviewers are `WeiJuLi`, `rcdesai29`, and `anilkommi`, each with write access.
- The two source PDFs are tracked under `docs/`.

Run `git status --short` before relying on the working-tree details above; they are a dated snapshot.

## Current focus

[PR #4](https://github.com/Ulrixon/VIVA/pull/4) was open on 2026-10-01 and is now merged (`7211507`); its October 1 updates integrate backend PR #5, document verified manual provisioning/deployments, and add Terraform validation CI. Existing review requests are for `WeiJuLi`, `rcdesai29`, and `anilkommi`. The development cloud foundation is provisioned; Pages and the reviewed task-1.3 API are manually deployed. Do not describe the undeployed transcription Worker as released, or claim the full endpoint-used-by-deploy-jobs criterion passes: backend-deploy (PR #8) and deploy-frontend workflows exist on `main` as of 2026-10-10, but their hosted run results were not checked, and the transcription Worker has no deploy job. No cloud mutations were needed for these updates. Keep the Queue consumer disabled and migrate private local Terraform state before team/CI plan/apply; backend-disabled configuration validation needs no shared state.

Sprint 1 task 9.2 (Rahil): the upload contract for `/UploadUrl` (`POST` recommended, pending team confirmation) and upload completion (`POST /UploadMedia`, a working name) is now on `main` through merged [PR #3](https://github.com/Ulrixon/VIVA/pull/3). It is design only. Its revisions separate documented facts, engineering defaults, and MVP assumptions A1–A3 (Submit locks; transcription right after Submit, one job per submission; no deadline wait), and sort follow-ups into three product questions, one coordination item (task 3.1 upload-attempt storage), one ownership gap (Submit endpoint), and two implementation checks. Dependencies: 1.3, 1.11, 3.1, 4.2, 4.3, 4.5, and an unassigned queue worker. Next step: raise the product questions at the team meeting and coordinate implementation ownership, not request re-approval of the already merged PR.

Sprint 1 task 1.3: PR #5 is merged and `viva-dev-api` is manually deployed with backend version `2e842aa` (last commit touching `backend/`). The code includes per-task acceptance criteria, manual deployment, and pre-PR check scripts, with Workers Logs configured in Wrangler. Earlier `6eb54eb`/`d2c9b97` releases and their reported startup/latency warnings are historical, not the current version. Docs-only or memory-only commits do not require redeployment. As of 2026-10-10, `main` deploys the backend automatically on merges changing `backend/**` (backend-deploy, PR #8) and runs pytest on PRs (backend-tests, PR #9); hosted run results were not checked. Future backend PRs should retain the required pre-PR check report.

The user chose GitHub Actions **Direct Upload** for Cloudflare Pages. Cloudflare account ID is `9e218d6992d11d516d1047fae094426d`; Supabase organization slug is `yrfrghuietftrkeiodvj`; existing project ref is `mrfgptvywxcdxqyczxwh`; region is `us-east-2`. Pages serves `https://viva-dev.pages.dev`; the API health endpoint is `https://viva-dev-api.cchengshun.workers.dev/health`. The transcription Worker has no code and the Queue has no consumer. Never copy token values into this memory bank.

## Recommended next actions

These are recommendations inferred from the current state, not an approved schedule:

1. Migrate local Terraform state to an encrypted, access-controlled shared backend before others run Terraform plan/apply; credential-free backend-disabled validation is already supported.
2. Align older Flask design references with the implemented task-1.3 FastAPI scaffold; preserve any remaining team architecture decisions explicitly.
3. Confirm the MVP boundary for AI suggestions versus “auto grading.”
4. Confirm the ARC API model/access details and the privacy path for recordings and transcripts.
5. Define application roles and permissions, including whether admin and department-chair views exist in the MVP.
6. Turn the conceptual data model into a schema with ownership rules and migrations.
7. Resolve the task 9.2 product questions (recording granularity, attempts, `GET` vs `POST /UploadUrl`), assign the Submit endpoint, and align the other API contracts with it.
8. Add feature API/database integration, transcription handler, further tests, and CI/CD; the backend health scaffold is already deployed.
9. Establish acceptance criteria and measurable targets for the core end-to-end slice.

## Suggested first vertical slice

A useful first implementation slice would be:

`authenticated instructor creates an exam -> authenticated student sees it -> student creates submission metadata -> instructor sees the submission`

This exercises roles, core relational data, validation, and frontend/backend integration without depending immediately on video processing or AI vendors. This sequence is a recommendation, not a documented team commitment.

## Risks to keep visible

- Student recordings and transcripts are education records; access, retention, deletion, and vendor data handling need explicit policies.
- FastAPI health hosting is verified, but feature dependencies and Supabase connectivity from the Python Worker still need validation.
- Direct upload completion must be verified server-side; a client success message alone cannot prove the expected object exists.
- Transcription and diarization errors can attach rubric evidence to the wrong speaker.
- Prompt/model outputs must be treated as untrusted structured input.
- Browser speech recognition support is uneven.
- External quotas, pricing, uptime, retry behavior, and observability are not yet specified.
- Cloudflare's budget alerts are daily, usage-only notifications; R2 overage can still be billed. Supabase Free quotas can restrict service. Before uploads/transcription are enabled, design per-upload limits, rate limits, authentication, and a retention policy.

## Handoff note

For the next AI session: read `decisions-and-open-questions.md`, verify this dated snapshot against current files, branches, GitHub settings, and live services, then update this file and `progress.md` after meaningful changes. Do not treat memory as proof of live repository protection or infrastructure state.
