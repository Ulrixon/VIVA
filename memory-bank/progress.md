# Progress

Memory status updated: 2026-09-29 (after the Sprint 1 task 1.2 merge and the task 9.2 revision). Live infrastructure evidence dates to 2026-09-29 unless noted.

## Overall status

**Phase: Sprint 1 foundations; development infrastructure provisioned on `feat/cloud-infra`; frontend app shell merged into `main` via PR #2.**

The proposal and design are substantial, but the repository does not yet contain an executable application. All feature statuses below are based on the files present, not on statements written in future tense in the PDFs.

## Artifact status

| Artifact | Status | Evidence |
| --- | --- | --- |
| Product proposal | Complete draft | `docs/Capstone Project Proposal.pdf` |
| Architecture/resource design | Complete draft with unresolved inconsistencies | `docs/VIVA_Design_doc.pdf` |
| Architecture diagram | Draft | Design document Figure 1; caption is still “Enter Caption” |
| API/data-flow sequence diagrams | Draft | Design document Figures 2–7 |
| UI workflow and mockups | Draft | Design document Figures 8–12 |
| Root project overview | Current | `README.md` summarizes the product, planned MVP and architecture, repository structure, documentation, and design-only status |
| Repository ignore rules | Prepared for planned stack | `.gitignore` covers Python, Node/Vite, Cloudflare/Wrangler, Supabase, Docker, Vitest/Playwright, local secrets, and runtime media/data |
| Frontend app shell (Sprint 1 task 1.2) | Implemented, verified, and merged into `main` via [PR #2](https://github.com/Ulrixon/VIVA/pull/2) on 2026-09-29 (`178146f`) | React 19.3 + Vite 8.3 + TypeScript 6.0 + Tailwind 4.3 (`@tailwindcss/vite`), oxlint, static `src/components/AppShell.tsx`. Verified 2026-09-29: `npm run lint` and `npm run build` exit 0; built CSS contains Tailwind v4.3.3 output; a fresh clone of the branch ran `npm ci` + `npm run dev` (HTTP 200) and rendered the shell in a browser at 1280px and 375px with no console errors or horizontal overflow. |
| Backend API (Sprint 1 task 1.3) | FastAPI on Python Workers scaffold on branch `feat/backend-health-worker` (latest backend commit `2e842aa`, local, not pushed or PR'd as of 2026-10-01; includes the backend pre-PR check scripts) | `GET /health` and JSON 404 verified locally (pytest 2 passed; `pywrangler dev`) and live on 2026-10-01 at `https://viva-dev-api.cchengshun.workers.dev` (200 `{"status":"ok","version":"6eb54eb"}`; unknown route 404 `{"detail":"Not Found"}`). Redeployed `d2c9b97` (version ID `24d09eaa-884c-4427-ba2b-4c79874d2e75`) with Workers Logs enabled; pre-PR check passed with ⚠️ startup 3040 ms and about 1 s warm-median latency. Bundle 8.63 MiB uncompressed (13% of 64 MiB). `main` still has only the README scaffold. |
| Background worker folder | Scaffold only, on `main` via PR #1 | `worker/README.md`; no handler or queue binding |
| Database schema/migrations | Not present | No SQL or migration files |
| R2/Pages/Queue/Workers configuration | Provisioned on separate branch; app deployment pending | `feat/cloud-infra` has the tracked Terraform files; 2026-09-29 normal plan reported no changes; a later reviewed PR to `main` is gated on final acceptance criteria |
| Supabase project management | Imported on separate branch | Existing `VIVA` project in `us-east-2` is tracked in the feature branch's local Terraform state; a read-only Management API SQL query succeeded on 2026-09-29; no new project was created |
| Pull request template | On `main` | `.github/pull_request_template.md`, merged via PR #1 on 2026-09-29 |
| `main` branch protection | Live and verified on 2026-09-29 | GitHub API returned one approval, stale-review dismissal, last-push approval, admin enforcement, and no force pushes/deletion; direct push rejected with `GH006` |
| Repository-scaffold PR | Merged 2026-09-29 | [PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged as `19edef2` |
| Upload API contract (task 9.2) | Proposed; revisions with engineering defaults and MVP assumptions A1–A3 pushed to PR #3; awaiting review; not merged, not implemented | `docs/api/upload-contract.md` on branch `feat/upload-url-contract`; [PR #3](https://github.com/Ulrixon/VIVA/pull/3) targets `main`; Ulrixon approved an earlier revision on 2026-09-29, and the pushed revisions need re-approval because stale approvals are dismissed |
| Authentication integration | Not present | No implementation or Supabase configuration |
| Transcription integration | Not present | No worker or AssemblyAI client |
| AI grading integration/citation checker | Not present | No implementation, prompt, schema, or tests |
| Canvas export | Not present | No export module or example fixture |
| Automated tests | Backend pytest only, on `feat/backend-health-worker` | `backend/tests/test_health.py` (not on `main`, no CI); Vitest is Sprint 1 task 1.8 (Anil), pytest CI is task 1.6 (Rahil) |
| CI/CD | Not present | No GitHub Actions workflows |
| Application deployment | Not present | Cloudflare resource records exist on the feature branch, but no frontend/API/queue-handler code is deployed |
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

- Earlier infrastructure work is pushed on `feat/cloud-infra`. The user initially requested all tracked Terraform files remain there, but on 2026-09-29 confirmed a future infra PR should target `main` after the four final acceptance gates pass. No infra PR is open yet.
- The user selected GitHub Actions Direct Upload for Pages and supplied exact Cloudflare account and Supabase organization identifiers.
- Terraform 1.16.4 previously created seven Cloudflare resources and imported the existing Supabase project. On 2026-09-29, a refresh-only plan authenticated both providers and reported only API-normalized state values; a normal `plan -detailed-exitcode` returned 0 with no proposed changes. No apply was run. The local state and `.env` are Git-ignored; do not delete or commit them.
- The 2026-09-25 audit found Supabase Free/Nano and no add-ons, only a $0-base R2 Cloudflare subscription, no Workers Paid subscription, zero Pages deployments, and zero Queue producers/consumers. Both R2 buckets use Standard storage and remain private. This is a dated snapshot, not a future cost guarantee.
- Cloudflare account-wide $1, $5, and $10 budget alerts to `cchengshun@vt.edu` were verified on 2026-09-25; they notify but do not cap spending. The disabled-by-default Queue consumer is configured for future maximum concurrency of one.
- GitHub `main` protection was configured and read back on 2026-09-29. A direct push of a content-identical empty commit failed with `GH006: Protected branch update failed` and “Changes must be made through a pull request.” Remote `main` remained at `215e22b`.
- The repository scaffold from `chore/repository-foundation` was merged into `main` via PR #1 on 2026-09-29. That PR removed the old tracked Terraform scaffold from `main`, while `feat/cloud-infra` retains all Terraform files and local ignored state remains untouched.

## Final infrastructure job gates (user confirmed 2026-09-29)

| Job | Current evidence | Gate status |
| --- | --- | --- |
| Hosted Supabase/Postgres connection | Project `ACTIVE_HEALTHY` in `us-east-2`; read-only SQL through the Management API returned database `postgres` and user `supabase_read_only_user`. A native PostgreSQL client connection has not been demonstrated. | Not fully done: native database connection proof remains |
| Pages and Workers before GitHub Actions | Pages `viva-dev` exists with zero deployments; API and transcription Worker records exist. On 2026-10-01 `viva-dev-api` received real task-1.3 code by manual `pywrangler deploy` and is live at `https://viva-dev-api.cchengshun.workers.dev`; the transcription Worker still has no code; no deploy jobs exist. | Not done: the API endpoint exists, but no GitHub Actions deploy job uses it |
| Terraform provider access | Both Cloudflare and Supabase resources refreshed; normal Terraform plan exited 0 with no changes. No tokens were printed. | Verified |
| Private Cloudflare R2 | `viva-dev-recordings` is Standard/private; managed public URL disabled; no custom domains; anonymous GET to its disabled `r2.dev` URL returned HTTP 401. | Verified |

The user chose to wait for real app code rather than placeholder Pages/Worker deployments. Do not open the infra PR or call all jobs done until every gate passes; the eventual infra PR should target `main`. No GitHub Actions secret is currently configured. The Cloudflare alerts are notifications, not a cost cap.

## AI memory update rule

This file is for AI-session continuity, not human-facing reporting. Move an item to **Implemented** only when corresponding source/configuration exists. Mark it **Verified** only after an appropriate test, local run, or deployed check succeeds; record evidence and date. Recheck Git and live services before relying on an older snapshot.
