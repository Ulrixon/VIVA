# Decisions and Open Questions

Memory updated: 2026-09-26. Source documents reviewed: 2026-09-22.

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

2026-09-25 — Cloudflare budget alert
Decision: Create $1, $5, and $10 USD account-wide Cloudflare budget alerts for `cchengshun@vt.edu` through the Cloudflare API, outside Terraform. The $1 warning was approved first; $5 and $10 were added as escalation warnings during the minimum-cost audit.
Reason: The current Cloudflare Terraform provider lacks the `billing_budget_alert` type and `total_spend_dollars` filter even though the account's live API offers them.
Consequences: The alerts are informational only and reset each billing cycle; they do not cap usage or charges. `infra/terraform/create-budget-alert.mjs` is the idempotent creation command. A token with Notifications Write is required.

2026-09-25 — Minimum-cost development posture
Decision: Keep Supabase on its existing Free/Nano tier with no add-ons, Cloudflare Workers without a Paid subscription, R2 on private Standard storage, and the Queue consumer disabled until code is tested. Limit future consumer concurrency to one initially.
Reason: The live account audit found these are the lowest-scale settings currently in use, with no deployed Pages or Worker application and no Queue producers/consumers. Standard R2 storage qualifies for the free tier; its Infrequent Access class does not.
Consequences: Future upgrades, uploads, queue producers, and external transcription/AI integrations need a cost review and application-level usage limits. The one-consumer limit is not a spending cap and can cause a backlog to expire after 24 hours.

2026-09-26 — AI-only memory bank
Decision: Use `memory-bank/` only to preserve context between AI assistant sessions, not as human-facing documentation or authoritative project status. `AGENTS.md` directs future AI sessions to read and update it.
Reason: The user explicitly designated the memory bank for AI memory preservation only.
Consequences: Keep setup and project guidance in human-facing READMEs. Verify dated memory against current files and services, and never place secrets or student data in memory files.

## Blocking decisions before scaffolding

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

**Conflict:** The proposal says `/UploadVideo`; a sequence diagram says `/UploadMedia`. The design does not say how the backend safely confirms a direct R2 upload.

**Decision needed:** Specify create-upload, finalize-upload, object validation, idempotency, size/type limits, expiry, abort/retry, and cleanup behavior.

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
- Can a student pause, resume, or replace a submission after upload?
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
