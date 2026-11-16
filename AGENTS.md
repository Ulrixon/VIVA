# AI assistant context

`memory-bank/` exists only to preserve context between AI assistant sessions. It is not human-facing project documentation or a source of truth for current implementation or cloud state.

- Before project work, read `memory-bank/README.md`, `memory-bank/active-context.md`, and `memory-bank/progress.md`, then find relevant task notes with `rg --files memory-bank/tasks`. Read other memory files relevant to the task.
- Verify dated memory claims against the repository, tests, Git/Terraform state, and live services when relevant. Never treat planned features in the PDFs as implemented.
- After meaningful changes, update the active context, progress, verification and confirmed decisions in one task-specific file under `memory-bank/tasks/`. Use a unique task/PR name and include dates and reasons. Keep facts separate from recommendations.
- Do not add per-PR checkpoints to the shared memory README, `active-context.md`, `progress.md` or `decisions-and-open-questions.md`; these retain historical snapshots and stable routing guidance. Change shared summaries only for shared policy or deliberate cross-project reconciliation. Preserve both histories when resolving older conflicts; do not use automatic ours/theirs/union merge policies.
- Never store tokens, passwords, `.env` contents, Terraform state, or student data in the memory bank.
- Keep human-facing project instructions in the root README or appropriate component README, not in the memory bank.
