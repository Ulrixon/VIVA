# VIVA Memory Bank

This folder exists **only to preserve context for future AI assistant sessions** working on VIVA. It is a compact, dated memory of the product intent, decisions, verified status, risks, and next steps. It is not human-facing project documentation, an authoritative task tracker, or a substitute for reading the repository and current service state.

Last memory sync: 2026-09-26. Live infrastructure was last checked on 2026-09-25; source PDFs were reviewed on 2026-09-22.

## AI session startup

1. Read [active-context.md](active-context.md) and [progress.md](progress.md) to recover the latest working state.
2. Read [project-brief.md](project-brief.md) and [product-context.md](product-context.md) when product intent matters.
3. Consult [architecture.md](architecture.md) before technical changes and [decisions-and-open-questions.md](decisions-and-open-questions.md) before treating a proposal as settled.
4. Verify dated claims against current files, Git status, Terraform state, and live services when relevant. Never assume this memory is current simply because it is present.

## Files

- `project-brief.md` — problem, users, goals, MVP, and stretch scope.
- `product-context.md` — workflows, user experience, and product principles.
- `architecture.md` — intended system, data, APIs, integrations, and constraints.
- `active-context.md` — present focus, immediate priorities, and working assumptions.
- `progress.md` — evidence-based implementation status and artifact inventory.
- `decisions-and-open-questions.md` — settled principles, provisional choices, conflicts, and missing decisions.

## Memory rules for AI assistants

- Source files, tests, current Git/Terraform state, and verified live service settings take precedence over this memory for implementation status. The PDFs describe a planned system, not completed features.
- Record confirmed post-PDF decisions here with date and reason. Keep unresolved contradictions explicit.
- Update `active-context.md` and `progress.md` after meaningful changes so a later AI session can resume accurately. Separate observed facts from recommendations and note when observations were made.
- Never store API tokens, passwords, `.env` contents, Terraform state, or student data here. Account/project identifiers and non-secret resource names may be recorded when needed for continuity.
- Keep human-facing setup instructions and operational guidance in the main or infrastructure README. This folder is for AI memory preservation only.

## Latest preserved state

As of the 2026-09-25 infrastructure check, the `feat/cloud-infra` branch was pushed. Terraform manages the imported Supabase project and seven provisioned Cloudflare resources; the application and CI/CD are not deployed. The cost audit found Supabase Free/Nano with no add-ons, no Cloudflare Workers Paid subscription, private Standard-class R2 buckets, no Pages deployment, and no Queue producers or consumers. Cloudflare account-wide $1, $5, and $10 usage-budget alerts were active; they warn but do not cap charges. The disabled Queue consumer is configured for a maximum concurrency of one when later enabled. A refreshed Terraform plan reported no changes. The 2026-09-26 memory-only update adds `AGENTS.md` and clarifies that this folder is AI-only. See `active-context.md` and `progress.md` for evidence and limitations.

## Reviewed sources

- `README.md`
- `docs/Capstone Project Proposal.pdf` (8 pages)
- `docs/VIVA_Design_doc.pdf` (17 pages, including architecture diagrams, sequence diagrams, and UI sketches)
- Repository structure, Git status, and Git history as observed on 2026-09-22
