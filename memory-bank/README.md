# VIVA Memory Bank

This folder exists **only to preserve context for future AI assistant sessions** working on VIVA. It is a dated memory of product intent, decisions, verified status, risks, and next steps. It is not human-facing project documentation or a source of truth for current implementation or cloud state.

Last memory sync: 2026-09-30. Source PDFs were reviewed on 2026-09-22; cloud infrastructure was last audited on 2026-09-29. GitHub branch and collaborator state was checked on 2026-09-30.

## AI session startup

1. Read [active-context.md](active-context.md) and [progress.md](progress.md) to recover the latest working state.
2. Read [project-brief.md](project-brief.md) and [product-context.md](product-context.md) when product intent matters.
3. Consult [architecture.md](architecture.md) before technical changes and [decisions-and-open-questions.md](decisions-and-open-questions.md) before treating a proposal as settled.
4. Verify dated claims against current files, Git branches, Terraform state, and live services when relevant. Never assume this memory is current simply because it is present.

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

[PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged the component scaffolds and repository protections into `main`, and [PR #2](https://github.com/Ulrixon/VIVA/pull/2) merged the React/Vite frontend shell on 2026-09-29. [PR #3](https://github.com/Ulrixon/VIVA/pull/3) also merged the proposed upload contract; fetched `origin/main` is `e1ab973`. `feat/cloud-infra` retains Terraform for the imported Supabase project and seven Cloudflare resources. A 2026-09-29 live check verified a dedicated native PostgreSQL-protocol connection through Supabase's session pooler, Cloudflare/Supabase Terraform authentication and a no-change plan, and private R2 access denial. The real frontend shell was manually deployed to Pages and its public URLs returned HTTP 200. Worker records have never been deployed and no deploy jobs exist; the user disallowed placeholder Worker code. On 2026-09-30, the user requested a cloud-services PR now and teammate reviews, superseding only the earlier restriction on opening it before all gates pass. The Worker/deploy-job task remains incomplete. Recheck live state before relying on this dated snapshot.

On 2026-09-30, [cloud-services PR #4](https://github.com/Ulrixon/VIVA/pull/4) opened from `feat/cloud-infra` to `main`. GitHub confirmed review requests for `WeiJuLi`, `rcdesai29`, and `anilkommi`; the PR is open and unmerged. The latest `main` was merged into the infra branch as `9ebc092`, preserving the upload contract unchanged. No cloud apply or deployment was performed to open the PR.

## Reviewed sources

- `README.md`
- `docs/Capstone Project Proposal.pdf` (8 pages)
- `docs/VIVA_Design_doc.pdf` (17 pages, including architecture diagrams, sequence diagrams, and UI sketches)
- Repository structure, Git status, and Git history as observed on 2026-09-22
