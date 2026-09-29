# VIVA Memory Bank

This folder exists **only to preserve context for future AI assistant sessions** working on VIVA. It is a dated memory of product intent, decisions, verified status, risks, and next steps. It is not human-facing project documentation or a source of truth for current implementation or cloud state.

Last memory sync: 2026-09-29. Source PDFs were reviewed on 2026-09-22; cloud infrastructure was last audited on 2026-09-25.

## AI session startup

1. Read [active-context.md](active-context.md) and [progress.md](progress.md) to recover the latest working state.
2. Read [project-brief.md](project-brief.md) and [product-context.md](product-context.md) when product intent matters.
3. Consult [architecture.md](architecture.md) before technical changes and [decisions-and-open-questions.md](decisions-and-open-questions.md) before treating a proposal as settled.
4. Verify dated claims against current files, Git branches, and live services when relevant.

## Files

- `project-brief.md` — problem, users, goals, MVP, and stretch scope.
- `product-context.md` — workflows, user experience, and product principles.
- `architecture.md` — intended system, data, APIs, integrations, and constraints.
- `active-context.md` — present focus, immediate priorities, and working assumptions.
- `progress.md` — evidence-based implementation status and artifact inventory.
- `decisions-and-open-questions.md` — settled principles, provisional choices, conflicts, and missing decisions.

## Memory rules for AI assistants

- Source files, tests, Git/Terraform state, and verified live service settings take precedence over this memory. The PDFs describe plans, not completed features.
- Record confirmed decisions with date and reason. Keep unresolved contradictions explicit and separate observations from recommendations.
- Update `active-context.md` and `progress.md` after meaningful changes so a later AI session can resume accurately.
- Never store API tokens, passwords, `.env` contents, Terraform state, or student data here.
- Keep human-facing setup and contribution instructions in the root or component READMEs. This folder is for AI memory preservation only.

## Latest preserved state

The local `chore/repository-foundation` branch carries `frontend/`, `backend/`, and `worker/` scaffolds plus a PR template for review into `main`. The user chose to keep all tracked Terraform files on `feat/cloud-infra`, removing the older scaffold from the proposed `main` changes. The feature branch contains the provisioned Cloudflare/Supabase configuration and three usage-budget alerts. No application or CI/CD is deployed. A 2026-09-29 direct `main` push attempt failed because GitHub authentication was unavailable; it did not demonstrate branch protection. The scaffold commit is preserved on the PR branch, and local `main` has been realigned to `origin/main` to avoid an unreviewed direct push. GitHub branch protection is a separate live repository setting and must be verified before claiming it is active.

## Reviewed sources

- `README.md`
- `docs/Capstone Project Proposal.pdf` (8 pages)
- `docs/VIVA_Design_doc.pdf` (17 pages, including architecture diagrams, sequence diagrams, and UI sketches)
- Repository structure, Git status, and Git history as observed on 2026-09-22
