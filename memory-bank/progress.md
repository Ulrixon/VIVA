# Progress

Memory status updated: 2026-09-29. Live infrastructure evidence dates to 2026-09-25.

## Overall status

**Phase: documented concept; development infrastructure provisioned on `feat/cloud-infra`; application implementation not started.**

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
| Frontend folder | Published PR-branch scaffold only | `frontend/README.md`; no source or package manifest |
| Backend API folder | Published PR-branch scaffold only | `backend/README.md`; no executable API or dependency manifest |
| Background worker folder | Published PR-branch scaffold only | `worker/README.md`; no handler or queue binding |
| Database schema/migrations | Not present | No SQL or migration files |
| R2/Pages/Queue/Workers configuration | Provisioned on separate branch | `feat/cloud-infra` has the tracked Terraform files; 2026-09-25 refreshed plan reported no changes; no Terraform files are intended to remain tracked on `main` |
| Supabase project management | Imported on separate branch | Existing `VIVA` project in `us-east-2` is tracked in the feature branch's local Terraform state; no new project was created |
| Pull request template | Published on PR branch; merge pending | `.github/pull_request_template.md` in PR #1; not yet on remote `main` |
| `main` branch protection | Live and verified on 2026-09-29 | GitHub API returned one approval, stale-review dismissal, last-push approval, admin enforcement, and no force pushes/deletion; direct push rejected with `GH006` |
| Repository-scaffold PR | Open; review pending | [PR #1](https://github.com/Ulrixon/VIVA/pull/1) requests `rcdesai29`; GitHub reported `REVIEW_REQUIRED`/`BLOCKED` |
| Authentication integration | Not present | No implementation or Supabase configuration |
| Transcription integration | Not present | No worker or AssemblyAI client |
| AI grading integration/citation checker | Not present | No implementation, prompt, schema, or tests |
| Canvas export | Not present | No export module or example fixture |
| Automated tests | Not present | No test suites or test configuration |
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
- The proposed upload-completion endpoint is named both `/UploadVideo` and `/UploadMedia`.
- The ARC LLM model is explicitly marked “to confirm.”
- The architecture figure has a placeholder caption and a broken `Figure ??` reference.
- The exact development laptops and recording setup are placeholders.
- Admin appears in the architecture diagram but is absent from the documented three-role authorization model.
- The department chair is a persona, but no role or permission set is defined.
- The line between MVP AI suggestions and stretch-goal auto grading is ambiguous.
- No acceptance metrics, data-retention policy, API schemas, database constraints, or failure-state UX are specified.

## Infrastructure setup status at snapshot

- Earlier infrastructure work is pushed on `feat/cloud-infra`; the user explicitly requested all tracked Terraform files remain there, not on `main`.
- The user selected GitHub Actions Direct Upload for Pages and supplied exact Cloudflare account and Supabase organization identifiers.
- Terraform 1.16.4 previously created seven Cloudflare resources and imported the existing Supabase project. A refreshed `plan -detailed-exitcode` returned 0 on 2026-09-25. The local state and `.env` are Git-ignored; do not delete or commit them.
- The 2026-09-25 audit found Supabase Free/Nano and no add-ons, only a $0-base R2 Cloudflare subscription, no Workers Paid subscription, zero Pages deployments, and zero Queue producers/consumers. Both R2 buckets use Standard storage and remain private. This is a dated snapshot, not a future cost guarantee.
- Cloudflare account-wide $1, $5, and $10 budget alerts to `cchengshun@vt.edu` were verified on 2026-09-25; they notify but do not cap spending. The disabled-by-default Queue consumer is configured for future maximum concurrency of one.
- GitHub `main` protection was configured and read back on 2026-09-29. A direct push of a content-identical empty commit failed with `GH006: Protected branch update failed` and “Changes must be made through a pull request.” Remote `main` remained at `215e22b`.
- The repository scaffold is published on `chore/repository-foundation` in PR #1, with review requested from `rcdesai29`. At the last check GitHub reported `REVIEW_REQUIRED` and `BLOCKED`; a teammate approval and merge remain pending. The proposed PR removes the old tracked Terraform scaffold from `main`, while `feat/cloud-infra` retains all Terraform files and local ignored state remains untouched.

## AI memory update rule

This file is for AI-session continuity, not human-facing reporting. Move an item to **Implemented** only when corresponding source/configuration exists. Mark it **Verified** only after an appropriate test, local run, or deployed check succeeds; record evidence and date. Recheck Git and live services before relying on an older snapshot.
