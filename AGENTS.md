# AI assistant context

`memory-bank/` exists only to preserve context between AI assistant sessions. It is not human-facing project documentation or a source of truth for current implementation or cloud state.

- Before project work, read `memory-bank/README.md`, `memory-bank/active-context.md`, and `memory-bank/progress.md`. Read other memory files relevant to the task.
- Verify dated memory claims against the repository, tests, Git/Terraform state, and live services when relevant. Never treat planned features in the PDFs as implemented.
- After meaningful changes, update `active-context.md` and `progress.md`; record confirmed decisions in `decisions-and-open-questions.md` with dates and reasons. Keep facts separate from recommendations.
- Never store tokens, passwords, `.env` contents, Terraform state, or student data in the memory bank.
- Keep human-facing project instructions in the root README or appropriate component README, not in the memory bank.
