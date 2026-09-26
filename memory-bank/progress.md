# Progress

Status date: 2026-09-25

## Overall status

**Phase: documented concept; existing Supabase project imported, Cloudflare infrastructure pending; application implementation not started.**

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
| Frontend application | Not present | No frontend source or package manifest |
| Backend API | Not present | No Python application or dependency manifest |
| Database schema/migrations | Not present | No SQL or migration files |
| R2/Pages/Queue/Workers configuration | Prepared, not created | `infra/terraform/` defines seven Cloudflare resources; all create attempts returned HTTP 403 because the token lacks write permissions |
| Supabase project management | Imported | Existing healthy `VIVA` project in `us-east-2` is in Terraform state as `supabase_project.viva`; no new project was created |
| Authentication integration | Not present | No implementation or Supabase configuration |
| Transcription integration | Not present | No worker or AssemblyAI client |
| AI grading integration/citation checker | Not present | No implementation, prompt, schema, or tests |
| Canvas export | Not present | No export module or example fixture |
| Automated tests | Not present | No test suites or test configuration |
| CI/CD | Not present | No GitHub Actions workflows |
| Deployment | Not evidenced | Terraform apply imported Supabase but created no Cloudflare resources or application deployment |
| Memory bank | Created | `memory-bank/` |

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

- The previous documentation/memory-bank work was pushed in commit `9347cc2`.
- The user selected GitHub Actions Direct Upload for Pages and supplied exact Cloudflare account and Supabase organization identifiers.
- The current `.env` is ignored by Git. Supabase PAT and Cloudflare R2 access work. The Cloudflare token has only Read permissions for Pages, Workers Scripts, Queues, R2, and Notifications; create requests returned HTTP 403.
- Terraform 1.16.4 `validate` succeeded. A saved plan showed 1 import, 7 creates, 0 changes, and 0 destroys. Apply imported the existing Supabase project, but no Cloudflare resource was created. Terraform state lists only `supabase_project.viva`; live Cloudflare lists show no `viva-dev` names. A fresh plan is required after replacing the token.
- The user requested a $1 Cloudflare account-wide budget alert. Cloudflare's eligible alert types include `billing_budget_alert`, but the current Terraform provider does not model its dollar threshold; API-vs-Terraform-only choice and email recipient are pending.

## How to update this file

Move an item to **Implemented** only when corresponding source/configuration exists. Mark it **Verified** only after an appropriate test, local run, or deployed check succeeds, and record that evidence in the table or session notes.
