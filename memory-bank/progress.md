# Progress

Memory status updated: 2026-09-26. Live infrastructure evidence dates to 2026-09-25.

## Overall status

**Phase: documented concept; development infrastructure provisioned; application implementation not started.**

The proposal and design are substantial, but the repository does not yet contain an executable application. All feature statuses below are based on the files present, not on statements written in future tense in the PDFs.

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
| Frontend application | Not present | No frontend source or package manifest |
| Backend API | Not present | No Python application or dependency manifest |
| Database schema/migrations | Not present | No SQL or migration files |
| R2/Pages/Queue/Workers configuration | Provisioned, verified | Seven Cloudflare resources created through Terraform; refreshed plan reports no changes; R2 public domains disabled |
| Supabase project management | Imported | Existing healthy `VIVA` project in `us-east-2` is in Terraform state as `supabase_project.viva`; no new project was created |
| Cloudflare budget alerts | Created, verified | $1, $5, and $10 account-wide usage alerts to `cchengshun@vt.edu`; all three read back via API without duplicates |
| Minimum-cost tier audit | Verified snapshot | Supabase organization Free, sole VIVA project Nano, no project add-ons; Cloudflare subscription API returned only $0-base R2 and no Workers Paid subscription; Queues have zero producers/consumers; Pages has zero deployments |
| Authentication integration | Not present | No implementation or Supabase configuration |
| Transcription integration | Not present | No worker or AssemblyAI client |
| AI grading integration/citation checker | Not present | No implementation, prompt, schema, or tests |
| Canvas export | Not present | No export module or example fixture |
| Automated tests | Not present | No test suites or test configuration |
| CI/CD | Not present | No GitHub Actions workflows |
| Application deployment | Not present | Pages and Worker records exist, but no frontend/API/queue-handler code is deployed |
| AI memory bank | Current for this snapshot | `memory-bank/` preserves AI-session context only; `AGENTS.md` directs future AI sessions to read and maintain it; infrastructure facts were synced after the cost audit and alert changes |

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
- The proposed upload-completion endpoint is named both `/UploadVideo` and `/UploadMedia`.
- The ARC LLM model is explicitly marked “to confirm.”
- The architecture figure has a placeholder caption and a broken `Figure ??` reference.
- The exact development laptops and recording setup are placeholders.
- Admin appears in the architecture diagram but is absent from the documented three-role authorization model.
- The department chair is a persona, but no role or permission set is defined.
- The line between MVP AI suggestions and stretch-goal auto grading is ambiguous.
- No acceptance metrics, data-retention policy, API schemas, database constraints, or failure-state UX are specified.

## Infrastructure setup status at snapshot

- Earlier documentation and Terraform import work were pushed to `main`; current cloud-infrastructure changes, including the minimum-cost audit and tiered alerts, were pushed to `origin/feat/cloud-infra`.
- The user selected GitHub Actions Direct Upload for Pages and supplied exact Cloudflare account and Supabase organization identifiers.
- The current `.env`, Terraform state, and saved plans are ignored by Git. A new active Cloudflare token with Pages, Workers Scripts, Queues, R2, and Notifications Write permissions was verified without exposing its value.
- Terraform 1.16.4 created seven Cloudflare resources; the existing Supabase project was imported. A refreshed `plan -detailed-exitcode` returned 0 with no changes. API checks confirmed both R2 buckets have `r2.dev` disabled and no custom domains.
- A 2026-09-25 cost audit confirmed Supabase Free/Nano and no add-ons, only a $0-base R2 Cloudflare subscription, no Workers Paid subscription, zero Pages deployments, and zero Queue producers/consumers. Both R2 buckets use the Standard storage class, which qualifies for the R2 free tier. Cloudflare's billable-usage API returned no rows at the time of the audit; this does not guarantee future charges are zero.
- The user approved a $1 Cloudflare account-wide budget alert through the API to `cchengshun@vt.edu`; $5 and $10 escalation alerts were subsequently added. `infra/terraform/create-budget-alert.mjs` confirmed all three idempotently. Policy IDs: $1 `d4855e8665ed4af6a1765d1b5190aea6`, $5 `d77ca9455520464caec1cda845902cbd`, $10 `31c49b6615254b4f97318611157a1591`. These notify but do not cap spending.
- The disabled-by-default Queue consumer now has a future maximum concurrency of one when enabled. This controls simultaneous processing, not total Queue or external API usage; excessive backlog can expire after 24 hours.
- Terraform state is local to this checkout. A shared encrypted backend is still required before team or CI runs Terraform; a fresh clone without this state must not apply against existing resources.

## AI memory update rule

This file is for future AI-session continuity, not human-facing project reporting. Move an item to **Implemented** only when corresponding source/configuration exists. Mark it **Verified** only after an appropriate test, local run, or deployed check succeeds; record the evidence and date. Recheck Git and live services before relying on an older snapshot.
