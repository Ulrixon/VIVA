# VIVA Memory Bank

This folder exists **only to preserve context for future AI assistant sessions** working on VIVA. It is a dated memory of product intent, decisions, verified status, risks, and next steps. It is not human-facing project documentation or a source of truth for current implementation or cloud state.

Last memory sync: 2026-10-12 (task 6.3 implementation). Source PDFs were reviewed on 2026-09-22, plus the Roles and Permissions PDF for the current authorization rules. Scoped R2 reports-bucket and hosted exam-table presence checks were performed on 2026-10-12; the broader cloud/native DB snapshot and minimum-cost audit remain dated separately below.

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

[PR #19](https://github.com/Ulrixon/VIVA/pull/19) is open from `feat/exam-document-upload` to `main`, with Anil (`anilkommi`) and Rahil (`rcdesai29`) requested for review. Initial hosted backend/frontend tests and Pages preview passed on `13968b3`; preview `https://pr-19.viva-dev.pages.dev` returned 200 with valid public Auth configuration. This supersedes older unpushed/no-PR statements below. The Supabase Worker secret is configured, but upload code remains unmerged/undeployed and the preview does not mount the attachment control. Check current PR/head results before relying on this dated status.

Later 2026-10-12: the user requested task-6.3 PR publication and authorized Supabase runtime access on the existing Worker. Its `SUPABASE_SECRET_KEY` is now configured with a dedicated backend-only key; zero-row Data API read, secret-name read-back, and unchanged live health succeeded. Updated local test count is 175 backend/44 frontend, and Worker deployment dry-run passed. The current task's new blocks below supersede the earlier missing-secret gate; actual PR/CI status must be checked live. Builder/hosted attachment acceptance remains pending.

The latest task-6.3 snapshot is in the October 12 blocks of `active-context.md` and `progress.md`, superseding older statements that auth is local-only, the attachment route is absent, or only manual deployment workflows exist. Local branch `feat/exam-document-upload` is based on pulled `main` `e722ef8`; reusable upload control/backend code is implemented and locally verified, but not pushed/deployed and not hosted-acceptance complete. The user explicitly left missing Exam Builder integration pending. No credentials or student data are preserved here.

[PR #1](https://github.com/Ulrixon/VIVA/pull/1) merged repository foundations, [PR #2](https://github.com/Ulrixon/VIVA/pull/2) the frontend shell, [PR #3](https://github.com/Ulrixon/VIVA/pull/3) the proposed upload contract, and [PR #5](https://github.com/Ulrixon/VIVA/pull/5) the FastAPI health backend. As of 2026-10-10, `origin/main` is `ec8982a` and PR #4 (cloud foundation, `7211507`) is merged, along with PRs #7–#9 and #12–#14 (schema, backend deploy-on-merge, pytest on PRs, frontend pipeline); task 4.5 auth dependencies are on local `feat/auth-middleware`. The October 1 snapshot follows. The cloud foundation was provisioned and Pages and the API manually deployed. On 2026-10-01 Pages returned 200, API `/health` returned 200 with `2e842aa`, native Postgres login succeeded over TLS 1.3, private R2 denied anonymous access with 401, both Queues had no producers/consumers, and all three budget alerts were enabled. The transcription Worker was undeployed at that time; backend-deploy and deploy-frontend workflows now exist on `main` (hosted runs not checked). Credential-free Terraform validation CI was added to PR #4, with fresh-checkout formatting, backend-disabled readonly initialization, and validation passing locally. The API record now leaves endpoint/preview/log settings to Wrangler so Terraform will not disable them; repeat plan reported no changes. PR #4 has since merged; that is not a claim that all acceptance clauses are complete. Recheck live state before relying on this snapshot.

On 2026-09-30, [cloud-services PR #4](https://github.com/Ulrixon/VIVA/pull/4) opened from `feat/cloud-infra` to `main`. GitHub confirmed review requests for `WeiJuLi`, `rcdesai29`, and `anilkommi`; the PR has since merged (see above). The latest `main` was merged into the infra branch as `9ebc092`, preserving the upload contract unchanged. No cloud apply or deployment was performed to open the PR.

## Reviewed sources

- `README.md`
- `docs/Capstone Project Proposal.pdf` (8 pages)
- `docs/VIVA_Design_doc.pdf` (17 pages, including architecture diagrams, sequence diagrams, and UI sketches)
- Repository structure, Git status, and Git history as observed on 2026-09-22
