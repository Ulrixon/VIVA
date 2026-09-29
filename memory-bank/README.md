# VIVA Memory Bank

This folder exists **only to preserve context for future AI assistant sessions** working on VIVA. It is a dated memory of product intent, decisions, verified status, risks, and next steps. It is not human-facing project documentation or a source of truth for current implementation or cloud state.

Last memory sync: 2026-09-29. Source PDFs were reviewed on 2026-09-22; cloud infrastructure was last audited on 2026-09-29.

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

[PR #1](https://github.com/Ulrixon/VIVA/pull/1) (`chore/repository-foundation`: `frontend/`, `backend/`, `worker/` scaffolds plus a PR template) was merged into `main` on 2026-09-29 (merge commit `19edef2`). Sprint 1 task 1.2 (React/Vite/TypeScript/Tailwind app shell, owner Rahil Desai) was merged into `main` via [PR #2](https://github.com/Ulrixon/VIVA/pull/2) on 2026-09-29 (merge commit `178146f`). Task 9.2's proposed upload contract is in [PR #3](https://github.com/Ulrixon/VIVA/pull/3) on `feat/upload-url-contract`; see `active-context.md`. The feature branch `feat/cloud-infra` contains the provisioned Cloudflare/Supabase configuration and three usage-budget alerts. On 2026-09-29, GitHub protection rejected a direct `main` push with `GH006`. A live infrastructure audit verified Supabase read-only SQL access, successful Cloudflare/Supabase Terraform refresh and a no-change plan, and private R2 access denial. Pages had no deployment, Worker records had never been deployed, and no deploy jobs existed. The user chose to wait for real app code rather than placeholders; no infra PR is open. A future infra PR should target `main` only after all four final acceptance criteria pass, superseding the earlier permanent branch-only destination. Recheck live state before relying on this dated snapshot.

## Reviewed sources

- `README.md`
- `docs/Capstone Project Proposal.pdf` (8 pages)
- `docs/VIVA_Design_doc.pdf` (17 pages, including architecture diagrams, sequence diagrams, and UI sketches)
- Repository structure, Git status, and Git history as observed on 2026-09-22
