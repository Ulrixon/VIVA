# VIVA memory bank

This directory preserves context between AI sessions. The [project README](../README.md) and [user guide](../docs/user-guide.md) are the entry points for users and developers.

## Read first

1. Read [active context](active-context.md) for the current implementation and [progress](progress.md) for the dated status.
2. Read the [December 10 handoff](tasks/2026-12-10-project-handoff.md) for the source revision, deployment evidence, license and open work.
3. Check [decisions and open questions](decisions-and-open-questions.md) and find relevant task records with `rg --files memory-bank/tasks`. Verify each fact needed for new work against code, tests or the running service.

## Reference

| File | Purpose |
| --- | --- |
| [Project brief](project-brief.md) | Problem, scope and intended outcome |
| [Product context](product-context.md) | User roles, what they can do, and evaluation evidence |
| [Architecture](architecture.md) | Runtime boundaries, ownership and deployment |
| [Task records](tasks/) | Dated, feature-specific decisions and verification |

## Recording changes

Follow the [repository instructions](../AGENTS.md). Record a task's context, progress, confirmed decisions, verification and limits together in one uniquely named file under `tasks/`. Give source revisions and observation dates when relevant. Shared summaries are for stable guidance and deliberate project-wide reconciliation. This keeps unrelated PRs from editing the same log.

The expandable historical sections in the shared summaries preserve earlier branch and local-session evidence. Older files such as `student-cloud-submission.md` record what was true at the time of that task. To recover earlier versions of this index, architecture or brief, use Git history (for example, `git show 9d1271f:memory-bank/README.md`).

Keep private credentials, configuration values, state files and student records out of memory.
