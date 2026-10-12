# Progress

Memory status updated: 2026-10-12 (task 6.3 implementation). October 12 scoped cloud checks concern only R2 reports configuration and exam-table presence. Other cloud/native database and cost snapshots retain their original dates.

## Update 2026-10-12 — supersedes older implementation status

Publication snapshot: [PR #19](https://github.com/Ulrixon/VIVA/pull/19) is open/mergeable to `main`, with `anilkommi` and `rcdesai29` review requests. Initial hosted checks at `13968b3` passed: [backend pytest](https://github.com/Ulrixon/VIVA/actions/runs/38313539466), [frontend tests](https://github.com/Ulrixon/VIVA/actions/runs/38313539432), and [Pages preview](https://github.com/Ulrixon/VIVA/actions/runs/38313539993). Preview URL `https://pr-19.viva-dev.pages.dev` returned 200 and Cloudflare commit metadata matched. Public Auth key was verified as legacy anon and Auth settings returned 200. This does not prove a hosted attachment or render the unmounted control. Runtime DB secret setup is complete; upload-code deployment, Builder integration, and an approved real exam/instructor fixture remain pending. Earlier not-pushed/no-PR statements below are historical.

Later October 12: the user requested PR publication and cloud-readiness review, then authorized hosted Worker Supabase access setup. A dedicated `viva_dev_api` Supabase secret key with service_role template is installed as `SUPABASE_SECRET_KEY` on `viva-dev-api`; zero-row Data API access and secret-name read-back succeeded, and health remains 200/build `9f1f1a5` unchanged. Values never entered Git/chat/local files. This was a secret-only cloud configuration change, not an upload-code deployment or test-account/schema/object mutation. The earlier missing-secret requirement is satisfied.

Final pre-PR regression review: uncertain database gateway/server statuses retain R2 objects; **175 backend tests** now pass, plus **44 frontend tests**, lint/build, lock check, and Worker deployment dry-run. Pages PR previews deploy the existing app only: upload control is unmounted, backend deployment waits for main, and preview-origin CORS is not enabled. Actual R2/Postgres attachment acceptance remains unverified. Read PR/GitHub checks before asserting publication or hosted CI results.

Latest main `e722ef8` was pulled before creating local `feat/exam-document-upload`. Auth PR #16 and frontend login are merged on main; the older local-only/absent statements below are historical. Main also retains infrastructure, schema, and automatic frontend/backend CI/CD. The task branch is not pushed or deployed.

| Task 6.3 item | Status | Evidence |
| --- | --- | --- |
| Instructor attachment UI | Reusable control implemented, not mounted | `ExamDocumentUpload.tsx` plus client helper/tests; user chose Builder integration pending because no published Builder exists |
| Authenticated PDF route/storage helper | Implemented on task branch | `/exams/{exam_id}/documents`; existing auth dependency, active profile, course instructor enrollment, strict PDF/actual-size checks, private R2 binding, existing attachment table |
| Storage/schema dependency | Read-only verified 2026-10-12 | Standard `viva-dev-reports` exists with managed public domain disabled; hosted `exams`, `exam_documents`, `enrollments` tables exist; no new infrastructure/schema needed |
| Local tests | Passed | Backend 155; frontend 44; frontend lint/build; backend lock check. One existing Starlette warning. Existing frontend Vitest audit advisories: two critical, one moderate; no framework upgrade |
| Python Worker/R2 compatibility | Local verified with synthetic Auth/database | Production local Worker health 200/unauthenticated upload 401; scratch Worker uses production upload/storage code, real local R2 PDF put/get bytes match, reject cases no new objects/fixture rows, confirmed DB failure compensates new object |
| Hosted completion criterion | **Pending** | No shared deployment, actual Postgres attachment write, hosted synthetic account/exam, or cloud object upload was performed. DB secret + approved saved-exam/instructor fixture and owners' integration are needed |

The user expressly approved delivering the reusable control/backend route before Anil's Builder is available; that does not waive the final R2-object/exam-row acceptance check. Known failures trigger new-object cleanup. An uncertain DB write can already have committed, so the object is retained with a 409 and reconciliation guidance; do not assert every non-2xx means no attachment exists. PDF validation is not antivirus, and R2/Postgres are not atomic. Human-facing instructions are in `docs/api/exam-document-upload.md`; memory is AI-only. No cloud mutations, GitHub comments, push, or PR occurred.

## Update 2026-10-10

`origin/main` was at `ec8982a`. Now on `main` (merged since the October 1 snapshot): Terraform/cloud infrastructure (PR #4, `7211507`); SQL schema `database/viva_schema.sql` and `docs/Roles and Permissions.pdf` (PR #7, `8df9909`); backend deploy-on-merge workflow, task 1.7 (PR #8, `1e0b79b`); pytest workflow for PRs, task 1.6 (PR #9, `ded6c14`); frontend test/deploy pipeline and deploy-script updates (PRs #12–#14, `1cc3055`, `3894773`, `ec8982a`). Workflows on `main`: backend-deploy, backend-tests, deploy-frontend, frontend-tests, terraform-validation. Rows below that say the schema is absent, CI is absent, or PR #4 is open predate these merges. Whether the hosted runs of these workflows succeeded was not checked.

| Item | Status | Evidence |
| --- | --- | --- |
| Backend auth dependencies (task 4.5) | Implemented on local branch `feat/auth-middleware`; not pushed, no PR, not deployed | `backend/src/auth.py` (`current_user`, `require_account_role`), design in `docs/superpowers/specs/2026-10-10-auth-middleware-design.md`. 2026-10-10: `uv run pytest -v` passed 30 tests (28 auth tests). Local `pywrangler dev` with a temporary, uncommitted route: no token gave 401, a fake bearer token gave 401 via the real Supabase call, `/health` gave 200. No route uses the dependencies yet. Step 3 (course role) and step 4 (assignment/ownership) of the spec's request check are not implemented. |

## Overall status

**Phase: Sprint 1 foundations; infrastructure (PR #4), SQL schema (PR #7), backend deploy-on-merge (PR #8), pytest on PRs (PR #9), and frontend pipeline (PRs #12–#14) merged into `main` (`ec8982a` on 2026-10-10); backend auth dependencies (task 4.5) implemented locally on `feat/auth-middleware`.**

The executable application code is the frontend shell and FastAPI health scaffold. Feature API, database integration, and transcription remain unimplemented. All feature statuses below are based on source and checks, not future-tense statements in the PDFs.

## Artifact status

| Artifact | Status | Evidence |
| --- | --- | --- |
| Product proposal | Complete draft | `docs/Capstone Project Proposal.pdf` |
| Architecture/resource design | Complete draft with unresolved inconsistencies | `docs/VIVA_Design_doc.pdf` |
| Architecture diagram | Draft | Design document Figure 1; caption is still “Enter Caption” |
| API/data-flow sequence diagrams | Draft | Design document Figures 2–7 |
| UI workflow and mockups | Draft | Design document Figures 8–12 |
| Root project overview | Current | `README.md` summarizes the product, planned MVP and architecture, repository structure, and infrastructure status |
| Repository ignore rules | Prepared for planned stack | `.gitignore` covers Python, Node/Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest/Playwright, local secrets, and runtime media/data |
| Frontend app shell (Sprint 1 task 1.2) | Implemented, verified, and merged into `main` via [PR #2](https://github.com/Ulrixon/VIVA/pull/2) on 2026-09-29 (`178146f`) | React 19.3 + Vite 8.3 + TypeScript 6.0 + Tailwind 4.3 (`@tailwindcss/vite`), oxlint, static `src/components/AppShell.tsx`. Verified 2026-09-29: `npm run lint` and `npm run build` exit 0; built CSS contains Tailwind v4.3.3 output; a fresh clone of the branch ran `npm ci` + `npm run dev` (HTTP 200) and rendered the shell in a browser at 1280px and 375px with no console errors or horizontal overflow. |
| Backend API (Sprint 1 task 1.3) | Merged through PR #5 and manually deployed | `main` merge `f98f06f` includes FastAPI health source, pytest, Wrangler, and deployment/check scripts. On 2026-10-01, live `/health` returned 200 with `{"status":"ok","version":"2e842aa"}`; unknown route returned JSON 404. Two unit tests passed again with Python 3.13.5. No feature routes or database integration yet. |
| Background worker folder | Scaffold only, on `main` via PR #1 | `worker/README.md`; no handler or queue binding |
| Database schema/migrations | Not present | No SQL or migration files |
| R2/Pages/Queue/Workers configuration | Foundation provisioned; Pages/API manually deployed; PR #4 under review | The October 1 plan initially proposed disabling the API endpoint/logs. Scoped `ignore_changes` leaves API subdomain/observability to Wrangler; repeat plan reported no changes. Transcription record is undeployed and both Queues have zero producers/consumers. |
| Supabase project management | Imported on separate branch | Existing `VIVA` project in `us-east-2` is tracked in the feature branch's local Terraform state; a read-only Management API SQL query succeeded on 2026-09-29; no new project was created |
| Dedicated Postgres connection-check login | Created and native connection verified | `viva_native_probe` created through Management API SQL outside Terraform. `psycopg2` authenticated through the IPv4 session pooler on port 5432 with TLS 1.3, returning database `postgres` and the expected user. Password stored outside Git in a mode-0600 file; no application-data grants. |
| Cloudflare budget alerts | Created, verified | $1, $5, and $10 account-wide usage alerts to `cchengshun@vt.edu`; all three read back as enabled on 2026-10-01; informational only |
| Minimum-cost tier audit | Verified snapshot | Supabase organization Free, sole VIVA project Nano, no project add-ons; Cloudflare subscription API returned only $0-base R2 and no Workers Paid subscription; Queues had zero producers/consumers on 2026-09-25 |
| Pull request template | On `main` | `.github/pull_request_template.md`, merged via PR #1 on 2026-09-29 |
| `main` branch protection | Live and verified on 2026-09-29 | GitHub API returned one approval, stale-review dismissal, last-push approval, admin enforcement, and no force pushes/deletion; direct push rejected with `GH006` |
| Repository-scaffold PR | Merged 2026-09-29 | [PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged as `19edef2` |
| Frontend-scaffold PR | Merged 2026-09-29 | [PR #2](https://github.com/Ulrixon/VIVA/pull/2) merged as `178146f` |
| Upload API contract (task 9.2) | Proposed design merged into `main`; not implemented | `docs/api/upload-contract.md`; [PR #3](https://github.com/Ulrixon/VIVA/pull/3) merged as `e1ab973`, verified by fetching `origin/main` on 2026-09-30; preserve its engineering defaults, provisional assumptions A1–A3, and unresolved questions |
| Cloud-services PR | Merged (2026-10-10) | [PR #4](https://github.com/Ulrixon/VIVA/pull/4), `feat/cloud-infra` → `main`, merged as `7211507`; October 1 update included backend PR #5 and verified manual hosting. Deploy workflows landed later (see CI/CD row) |
| Authentication integration | Partial; backend dependencies only | 2026-10-10: task 4.5 auth dependencies (`current_user`, `require_account_role`) are implemented on local `feat/auth-middleware`, not pushed or deployed, and no route uses them yet. Signup (4.1) and login (4.4) are not covered by this work. |
| Transcription integration | Not present | No worker or AssemblyAI client |
| AI grading integration/citation checker | Not present | No implementation, prompt, schema, or tests |
| Canvas export | Not present | No export module or example fixture |
| Automated tests | Backend pytest on `main`; pytest runs on PRs via PR #9 (`ded6c14`) | `backend/tests/test_health.py`: two tests passed again on 2026-10-01 outside the restricted sandbox; Vitest is Sprint 1 task 1.8 (Anil); pytest CI (task 1.6, Rahil) merged via PR #9. Hosted run results not checked |
| Terraform configuration CI | On `main` via PR #4 (`7211507`); clean-checkout checks passed locally on 2026-10-01 | `.github/workflows/terraform-validation.yml`: Terraform 1.16.4 formatting, backend-disabled readonly init, and validation; no cloud credentials/state/plan/apply. Inspect live PR checks for GitHub-run results. |
| Application test/deployment CI/CD | On `main` as of 2026-10-10 (workflows exist; hosted run results not checked) | Backend pytest on PRs via PR #9 (`ded6c14`); backend deploy-on-merge via PR #8 (`1e0b79b`); frontend-tests and deploy-frontend workflows via PRs #12–#14. No CI or deploy success is claimed here |
| Application deployment | Pages shell and API health scaffold manually deployed | On 2026-10-01 Pages production returned 200 and API `/health` returned 200 with `2e842aa`. Transcription handler remains undeployed. As of 2026-10-10, Actions deploy workflows exist on `main` (PRs #8, #12–#14); their hosted run results were not checked. |
| AI memory bank | Current for this snapshot | `memory-bank/` is AI-only continuity context; `AGENTS.md` instructs future AI sessions to maintain it |

## Feature status

| Capability | Designed | Implemented | Verified |
| --- | :---: | :---: | :---: |
| Role-based login | Yes | No | No |
| Exam/rubric creation | Yes | No | No |
| Student recording/report submission | Yes | No | No |
| Direct-to-R2 upload | Yes | No | No |
| Queued transcription and diarization | Yes | No | No |
| Timestamped transcript storage | Yes | No | No |
| Evidence-linked AI suggestions | Yes | No | No |
| Citation validation | Yes | No | No |
| Voice and keyboard grading | Yes | No | No |
| Human score approval/override | Yes | No | No |
| Audit trail | Yes | No | No |
| Student evidence-linked feedback | Yes | No | No |
| Class analytics | Yes | No | No |
| Canvas CSV export | Yes | No | No |

## Documentation gaps affecting implementation

- FastAPI is specified in most sections, while Section 4.1 and Figure 1 specify Flask.
- The documents define no backend upload-completion endpoint. Figure 4's `POST /UploadVideo` is the browser-to-R2 upload, and `/UploadMedia` appears in no PDF (Figure 1 only has a Media Controller "Upload Media" operation).
- The ARC LLM model is explicitly marked “to confirm.”
- The architecture figure has a placeholder caption and a broken `Figure ??` reference.
- The exact development laptops and recording setup are placeholders.
- Admin appears in the architecture diagram but is absent from the documented three-role authorization model.
- The department chair is a persona, but no role or permission set is defined.
- The line between MVP AI suggestions and stretch-goal auto grading is ambiguous.
- No acceptance metrics, data-retention policy, API schemas, database constraints, or failure-state UX are specified.

## Infrastructure setup status at snapshot

- Earlier infrastructure work is pushed on `feat/cloud-infra`. The user initially requested all tracked Terraform files remain there, then selected `main` as the eventual PR destination. On 2026-09-30, the user explicitly requested opening the cloud-services PR now and teammate reviews, superseding the earlier PR-opening gate but not the unfinished task criteria.
- The user selected GitHub Actions Direct Upload for Pages and supplied exact Cloudflare account and Supabase organization identifiers.
- Terraform 1.16.4 previously created seven Cloudflare resources and imported the existing Supabase project. On 2026-09-29, a refresh-only plan authenticated both providers and reported only API-normalized state values; a normal `plan -detailed-exitcode` returned 0 with no proposed changes. No apply was run. The local state and `.env` are Git-ignored; do not delete or commit them.
- The 2026-09-25 audit found Supabase Free/Nano and no add-ons, only a $0-base R2 Cloudflare subscription, no Workers Paid subscription, zero Pages deployments at that time, and zero Queue producers/consumers. Pages gained one frontend-shell deployment on 2026-09-29. Both R2 buckets use Standard storage and remain private. This is a dated snapshot, not a future cost guarantee.
- Cloudflare account-wide $1, $5, and $10 budget alerts to `cchengshun@vt.edu` were verified on 2026-09-25; they notify but do not cap spending. The disabled-by-default Queue consumer is configured for future maximum concurrency of one.
- GitHub `main` protection was configured and read back on 2026-09-29. A direct push of a content-identical empty commit failed with `GH006: Protected branch update failed` and “Changes must be made through a pull request.” Remote `main` remained at `215e22b`.
- The repository scaffold from `chore/repository-foundation` was merged into `main` via PR #1 on 2026-09-29. That PR removed the old tracked Terraform scaffold from `main`, while `feat/cloud-infra` retains all Terraform files and local ignored state remains untouched.
- The frontend shell was merged into `main` via PR #2 on 2026-09-29; current `origin/main` was then merged into `feat/cloud-infra`, preserving Terraform.
- After `npm ci`, `npm run lint` and `npm run build` passed, Wrangler 4 manually deployed the `main` frontend artifact to Pages production. Cloudflare API reported successful deployment `ea9d3d88-4508-43a4-ab69-b6c417c57f11` for main commit `178146fc1e6cc8861383166c59d3564502944343`. The deployment and production URLs returned HTTP 200, and the live JS included the expected app-shell text.
- On 2026-09-29, Management API SQL as `postgres` created connection-check role `viva_native_probe` with no elevated role/database powers or application-data grants, a one-connection limit, and default read-only transactions. A native `psycopg2` session-pooler connection succeeded over TLS 1.3 and returned database `postgres` and current user `viva_native_probe`; repeat runs reused the role/password without rotation. A post-change Terraform plan exited 0 with no changes. Direct IPv6 was unreachable from this workspace. Server-certificate verification was not enabled because the project CA certificate was not supplied, and server-side SSL enforcement was off; neither setting was changed.
- On 2026-09-30, Terraform `validate` and `fmt -check -recursive` passed; Node syntax checks passed for both infrastructure helpers and Python compilation passed for the database-probe script. Validation initially failed because provider plugins could not start within the restricted sandbox; rerunning outside that restriction succeeded. No apply, database-role mutation, or application deployment was run for PR preparation.
- On 2026-09-30, latest `main` (`e1ab973`, including merged upload-contract PR #3) was merged into `feat/cloud-infra` as `9ebc092`. Documentation conflicts retained both the cloud evidence and the reviewed upload-contract context. [PR #4](https://github.com/Ulrixon/VIVA/pull/4) opened to `main`; GitHub read-back confirmed it is non-draft, open, conflict-free (`MERGEABLE`), and has all three teammate review requests. It was not merged.
- On 2026-10-01, backend [PR #5](https://github.com/Ulrixon/VIVA/pull/5) was merged into `main` as `f98f06f`. The user requested syncing those backend changes into PR #4 and documenting manual cloud deployment. Live checks confirmed Pages/API responses, healthy Supabase, the existing native database login, private R2/anonymous 401, idle Queues, and enabled alerts. Terraform originally proposed resetting API routing/logs; after excluding only Wrangler-owned `subdomain`/`observability` on the API record, a normal plan reported no changes and validation/format checks passed. No live apply, deployment, or DB-role change was run for this update.
- Later on 2026-10-01, the user requested Terraform validation CI in the same PR. The workflow uses SHA-pinned actions, Terraform 1.16.4, read-only repository permissions, relevant PR/main path filters, a timeout, and canceled superseded runs. A clean temporary checkout initialized the locked Cloudflare 5.24.0 and Supabase 1.11.0 providers without cloud credentials or state, and formatting/validation passed. Workflow syntax/security review passed. No plan/apply, deployment, state migration, secret setup, or branch-protection change was performed.

## Final infrastructure job gates (user confirmed 2026-09-29)

| Job | Current evidence | Gate status |
| --- | --- | --- |
| Hosted Supabase/Postgres connection | On 2026-10-01 project was healthy; the existing `viva_native_probe` authenticated using native PostgreSQL over TLS 1.3 through the IPv4 session pooler and returned database `postgres` and expected user. | Verified for native client via pooler |
| Pages and Workers before GitHub Actions | Pages shell and reviewed API health scaffold are manually deployed. October 1 checks returned Pages 200, API health 200 with `2e842aa`, and unknown-route JSON 404. Transcription is undeployed; no Actions deploy jobs exist. | Hosting verified; endpoint-used-by-deploy-jobs clause still incomplete |
| Terraform provider access | Both Cloudflare and Supabase resources refreshed; normal Terraform plan exited 0 with no changes. No tokens were printed. | Verified |
| Private Cloudflare R2 | `viva-dev-recordings` is Standard/private; managed public URL disabled; no custom domains; anonymous GET to its disabled `r2.dev` URL returned HTTP 401. | Verified |

The user authorized PR #4 before every completion criterion passes, then requested the latest backend merge/manual-deployment status update and Terraform validation CI on 2026-10-01. The deployed API is reviewed task-1.3 code, not a fabricated infra placeholder. Do not claim every Worker or all four jobs are complete: transcription is undeployed and GitHub Actions deployment workflows are absent. Validation CI does not close that gap. The PR update does not authorize merging or new cloud deployments. Cloudflare alerts are notifications, not a cost cap.

## AI memory update rule

This file is for AI-session continuity, not human-facing reporting. Move an item to **Implemented** only when corresponding source/configuration exists. Mark it **Verified** only after an appropriate test, local run, or deployed check succeeds; record evidence and date. Recheck Git and live services before relying on an older snapshot.
