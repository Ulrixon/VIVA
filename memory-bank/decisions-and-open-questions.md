# Decisions and Open Questions

Memory updated: 2026-09-29. Source documents reviewed: 2026-09-22.

## Durable product decisions in both documents

These principles are repeated consistently enough to treat them as current direction unless the team explicitly changes them:

- VIVA is a web application for the complete recorded oral-exam workflow.
- AI assists a human grader; it does not finalize grades.
- Suggestions must point to existing, timestamped transcript evidence.
- The backend validates that cited segments exist and belong to the correct submission.
- Graders can accept, override, or annotate each suggested score.
- Voice controls have keyboard equivalents.
- Structured data belongs in PostgreSQL and large recordings belong in object storage.
- Upload, transcription, and grading are separate steps; transcription is asynchronous.
- Approved grades are exported to Canvas through a manually uploaded CSV in the MVP.
- Development data should use mock recordings and synthetic students rather than real protected student records.

## Provisional technical choices

The documents propose the following, but no implementation or architecture decision record exists yet:

- React/TypeScript/Vite/Tailwind frontend on Cloudflare Pages.
- Python backend on Cloudflare Workers.
- Supabase PostgreSQL and Supabase Auth.
- Cloudflare R2 and Queues.
- AssemblyAI for timestamped transcription and speaker diarization.
- VT ARC LLM API for grading suggestions.
- Web Speech API for grader voice commands.
- GitHub Actions, Wrangler, Docker, pytest, Vitest, and Playwright for delivery and verification.

## Confirmed decisions after the source documents

2026-09-25 — Pages deployment mode
Decision: Use a Cloudflare Pages Direct Upload project, with future frontend deployments uploaded by GitHub Actions.
Reason: The user selected GitHub Actions as the build/deploy owner.
Consequences: The Pages project has no Cloudflare Git source; switching that same project to Git integration later is not supported. Application code and GitHub Actions workflows still need implementation.
Supersedes: The previously unspecified Pages deployment mode.

2026-09-25 — Existing Supabase project
Decision: Import the existing healthy `VIVA` project in organization `yrfrghuietftrkeiodvj`, region `us-east-2`, into Terraform rather than create a second `VIVA Dev` project.
Reason: The existing project matches the requested region and avoids duplicate resources and possible extra billing.
Consequences: Terraform ignores changes to the existing database password and instance size; future plans must show no unintended changes to the project. Local Terraform state must be protected and migrated to a shared backend before team use.
Supersedes: The initial scaffold that would have created `VIVA Dev`.

2026-09-25 — Minimum-cost development posture
Decision: Keep Supabase Free/Nano with no add-ons; Cloudflare Workers without a Paid subscription; private R2 Standard storage; and the Queue consumer disabled until a handler is tested. Use $1, $5, and $10 Cloudflare account-wide usage-budget warnings.
Reason: The live audit found these lowest-scale settings in use, and the user requested warnings against excess cost.
Consequences: Cloudflare alerts do not cap spending and do not cover future transcription/AI providers. The full Terraform configuration and API-managed alert helper remain on `feat/cloud-infra`.

2026-09-26 — AI-only memory bank
Decision: Use `memory-bank/` only for context preservation between AI sessions, not human-facing documentation or authoritative project status.
Reason: The user explicitly designated it for AI memory preservation only.
Consequences: Keep human guidance in the root/component READMEs and verify dated memory against current sources.

2026-09-29 — Repository branch split and review policy
Decision: Place `frontend/`, `backend/`, `worker/`, and a PR template on `main` through a reviewed pull request. Keep **all tracked Terraform files**, including the earlier scaffold, only on `feat/cloud-infra`. Require a pull request and one teammate approval for changes to `main`, with direct pushes rejected.
Reason: The user explicitly requested this layout, confirmed that the older Terraform scaffold should also be removed from `main`, and specified a reviewed PR plus proof of a blocked direct push as acceptance criteria.
Consequences: The local Git-ignored Terraform state must be preserved. GitHub branch protection requires a separate live settings change and read-back; a PR template alone cannot enforce review.
Review assignment: On 2026-09-29, the user approved requesting review from any existing repository collaborator. An actual collaborator approval is still pending.
Implementation evidence (2026-09-29): GitHub reported the intended `main` protection, rejected a direct push with `GH006`, and left `main` unchanged. PR #1 was subsequently approved and merged on 2026-09-29 (`19edef2`).

2026-09-29 — Final infrastructure acceptance and PR destination
Decision: Treat the four user-provided Supabase/Postgres, Pages/Workers, Terraform-authentication, and private-R2 criteria as strict gates before calling the jobs done or opening the `feat/cloud-infra` PR. Wait for real application code; do not deploy a health-only Worker or placeholder Pages site to satisfy the gate. Once all gates pass, target the infra PR to `main`.
Reason: The user explicitly confirmed these as the final job requirements, rejected placeholder deployment, and selected `main` as the eventual PR base.
Consequences: No infra PR is open while the Worker endpoint and deploy jobs are absent. Merging a future infra PR would put Terraform on `main`; do this only after review and the four gates pass. Keep current Terraform state private and unchanged in the meantime.
Supersedes: The earlier decision that Terraform should remain only on `feat/cloud-infra` permanently. That remains the present branch state, not the future merge destination.

2026-09-29 — Frontend toolchain versions (Sprint 1 task 1.2)
Decision: Scaffold `frontend/` from the current official create-vite 9.2.1 `react-ts` template (React 19, Vite 8, TypeScript ~6.0, oxlint) and add Tailwind CSS v4 through `@tailwindcss/vite`. Require Node `^20.19.0 || >=22.12.0`.
Reason: Sprint task 1.2 specifies React 19 + Vite + TypeScript + Tailwind without versions; the current template is the maintained default, and Vite 8's Node floor is documented upstream.
Consequences: The design document's Vite 7 / TypeScript 5 numbers are superseded for the frontend. `@vitejs/plugin-react` 6 requires Vite 8. Linting uses oxlint (template default), not ESLint. Vitest (task 1.8) and Pages deploy (task 1.9) build on this layout.
Supersedes: Design-document version numbers for Vite and TypeScript.

2026-09-29 — Task 9.2 MVP submission behavior (provisional)
Decision: For the MVP only, students may re-record before Submit; Submit makes the submission final and locked (A1); transcription starts right after Submit as one job for that submission (A2); no waiting for the due date and no scheduler (A3).
Reason: The user chose the simplest behavior after the team replied that it may "first implement one of them or let the instructor select attempts." The design documents do not say whether Submit locks, whether resubmission is allowed, or what happens at the due date.
Consequences: A1–A3 are current MVP assumptions, not documented facts or permanent architecture. Configurable/multiple attempts are deferred to the next team meeting and are not designed. The Submit endpoint has no owner.
Supersedes: The earlier task 9.2 wording that labelled Submit-locks and transcribe-at-Submit as documented.

2026-10-01 — Backend scaffold on Cloudflare Python Workers (task 1.3)
Decision: Scaffold `backend/` as FastAPI on Cloudflare Python Workers using pywrangler (`workers-py`) and `workers.asgi.entrypoint`, deploying to the existing Terraform-created Worker `viva-dev-api` with `workers_dev: true`. `GET /health` returns `{"status","version"}`, where `version` comes from the `BUILD_VERSION` var (default `dev`, set to the short commit SHA at deploy with `--var`). The FastAPI app lives in `src/app.py` (no Workers imports, so pytest can load it) and `src/entry.py` holds the Workers glue.
Reason: The user's assigned task specifies FastAPI on Python Workers with Wrangler and a `/health` endpoint whose deployed response includes the build version. Cheng-Shun approved deploying to his account. The account had no `workers.dev` subdomain; the user registered the dashboard default, `cchengshun.workers.dev`.
Consequences: This is task deliverable code, not a placeholder deployed to satisfy the infra gate, but it does give `viva-dev-api` a live endpoint. Cloudflare's FastAPI template requires Python >=3.13; the Workers runtime bundles CPython 3.14 (Pyodide). Preview URLs are enabled by default because `preview_urls` is unset. A `terraform plan` on `feat/cloud-infra` has not yet been run to confirm Wrangler's subdomain/code changes cause no drift.
Supersedes: Nothing; it implements the FastAPI side of the open framework conflict for this task without a formal team decision.

2026-10-01 — Backend pre-PR check for every backend API PR
Decision: Before each backend PR, deploy with `backend/scripts/deploy.sh` and paste the Markdown report from `backend/scripts/pre-pr-check.sh <task-id>` into the PR. Section A covers pytest plus per-task acceptance criteria in `backend/acceptance/task-<id>.sh` against the deployed Worker. Section D covers whether the deployed version is current, startup time, bundle size, Workers Logs, and latency. Any ❌ fails. ⚠️ items need an explanation in the PR. The deployed `BUILD_VERSION` is the last commit that changed `backend/`, so docs and memory-bank commits do not force a redeploy.
Reason: The user asked for a repeatable pre-PR check whose record appears in each backend PR. Cloudflare's limits page (updated 2026-09-05) gives a 64 MiB uncompressed Worker size for Free and Paid and no compressed limit (the earlier 3 MB-compressed advice was outdated), plus a 1-second startup limit. Python Workers reported 2867–3040 ms at deploy yet deployed, so startup time is recorded as ⚠️, not a failure.
Consequences: The PR template has a "Backend pre-PR check" section and a checklist item. Workers Logs (`observability.enabled`) is now set in `wrangler.jsonc`; whether Terraform manages that setting is unconfirmed.
Supersedes: Nothing.

## Blocking decisions before implementation

### 1. Backend framework

**Conflict:** The proposal and Sections 2–3 of the design document specify FastAPI. Section 4.1 and the architecture figure specify Flask.

**Decision needed:** Select one framework and update the design, dependency plan, deployment proof of concept, and API conventions to match.

### 2. MVP AI boundary

**Conflict:** AI-proposed scores are described throughout the core grading flow and MVP, while “auto grading using AI” is also listed as a stretch goal.

**Decision needed:** Define whether MVP includes evidence retrieval only, criterion-level score suggestions, or another clearly bounded behavior. Human approval should remain mandatory under the current principles.

### 3. Roles and authorization

**Conflict:** The text defines instructor, TA, and student. The architecture figure adds an admin view, and the chair persona implies cross-section reporting.

**Decision needed:** Define the MVP role matrix, course/section boundaries, grader assignment rules, and who can approve, export, or view aggregate data.

### 4. Submission upload contract

**Gap (corrected 2026-09-29 after visual inspection of design Figures 1 and 4):** `POST /UploadVideo` in Figure 4 and in the proposal is the browser's upload to R2 through the signed URL, not a backend endpoint. No project PDF contains the path `/UploadMedia`; Figure 1 only lists a Media Controller operation labeled "Upload Media". The documents define no backend completion endpoint. In Figure 4, R2 notifies the Media Service, which records the submission. The design does not say how the backend safely confirms a direct R2 upload.

**Decision needed:** Specify create-upload, finalize-upload, object validation, idempotency, size/type limits, expiry, abort/retry, and cleanup behavior.

**Status (2026-09-29, task 9.2, third revision, pushed to PR #3):** `docs/api/upload-contract.md` (branch `feat/upload-url-contract`, PR #3) separates three kinds of statement. *Documented facts:* re-recording is available before final submission (design 5.3, Figure 10); exams have due dates (design 5.2); one transcription job per submission (Table 2); a job is placed "after a video is uploaded" and retried, then error status (design 2.7); one submission row per student submission (design 2.5); role comes from the Supabase token (Table 2); the Sprint 1 plan names FastAPI on Python Workers for task 1.3. The documents do not say whether Submit locks, whether resubmission is allowed, what happens at the due date, or exactly when transcription starts. *Current MVP assumptions, not team decisions:* A1 Submit makes the submission final and locked; A2 transcription starts right after Submit as one job for that submission (follows from A1); A3 no waiting for the due date and no scheduler. The team replied it may "first implement one of them or let the instructor select attempts"; configurable/multiple attempts are deferred to next week's meeting and are not designed. *Task 9.2 engineering defaults:* browser-called completion with server-side R2 verification; `POST /UploadMedia` as a working name (not a design path); camelCase JSON; no `/v1`; one flow for video and PDF via `kind`; proposed configurable limits (500 MB webm/mp4, 25 MB PDF) and cleanup timers with exact periods TBD; final-recording retention is out of scope. *Product/design questions for the team:* (1) recording per exam vs per question; (2) configurable/multiple attempts (deferred); (3) confirm `GET` -> `POST /UploadUrl` (recommended; the design and task title say `GET`). *Coordination item:* how task 3.1 stores upload-attempt state (persistent state required, separate table not mandated). *Ownership gap:* no task owns the Submit endpoint that finalizes the submission and enqueues transcription. *Implementation checks:* R2 presigning in FastAPI on Python Workers (task 1.3); re-check limits and timers against task 5.1 recordings.

## External confirmations needed

- Exact VT ARC model, credentials, structured-output support, quotas, retention, and availability.
- Whether transcripts or recordings sent to each vendor satisfy university privacy requirements.
- AssemblyAI URL-access pattern, file limits, diarization quality expectations, webhook versus polling flow, and retention/deletion settings.
- Cloudflare Python Workers support for the chosen backend dependencies and Supabase client approach.
- Canvas CSV column contract and a representative import fixture.
- Service budgets, quotas, rate limits, and expected class/concurrency scale.

## Product and data questions

- Is an exam one recording per question or one recording for the entire exam?
- Are written reports optional per exam, per question, or always optional?
- Can a student pause, resume, or replace a submission after upload? (Task 9.2 MVP assumption: re-record before Submit; Submit locks. Attempts are deferred to team discussion.)
- What states make up the submission/transcription/grading lifecycle?
- What score types and rubric scales are supported?
- Does the instructor alone finalize grades, or can a TA do so?
- How are grader disagreements calculated and resolved?
- Which feedback is visible to students, and when is it released?
- What is the retention/deletion policy for videos, reports, transcripts, prompts, model responses, and audit logs?
- How are consent, accessibility, accommodations, and failed recordings handled?

## Engineering questions

- Monorepo layout and package/dependency management.
- Local emulation strategy for Workers, Queues, R2, and Supabase.
- Database schema, row-level security, migrations, seed data, and transaction boundaries.
- API naming/versioning, error envelope, pagination, and OpenAPI ownership.
- Queue idempotency, retry limits, dead-letter handling, and reconciliation jobs.
- LLM response schema, prompt versioning, validation, timeout/fallback behavior, and auditability.
- Observability, secret management, environment separation, backups, and disaster recovery.
- Browser support matrix for recording, playback, mobile feedback, and speech recognition.
- Quantitative acceptance criteria for speed, transcription accuracy, evidence validity, accessibility, and grading consistency.

## Decision log template

When a question is resolved, add an entry here:

```text
YYYY-MM-DD — Decision title
Decision: What was chosen.
Reason: Why it was chosen.
Consequences: What must change or be accepted.
Supersedes: Earlier document/decision, if any.
```
