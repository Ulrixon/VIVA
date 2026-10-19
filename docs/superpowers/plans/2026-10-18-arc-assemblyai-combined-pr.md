# ARC + AssemblyAI Combined PR Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring PR #11 (`feat/arc-llm-client`) up to date with `main`, add the AssemblyAI access work to it, and have the backend deploy copy both `ARC_API_KEY` and `ASSEMBLYAI_API_KEY` GitHub Actions secrets to the `viva-dev-api` Worker.

**Architecture:** Two merge commits on the PR branch (`origin/main`, then local `feat/assemblyai-access`), resolving conflicts by keeping both sides. The existing ARC secret-sync step in `backend-deploy.yml` becomes one loop over both secret names. Docs and memory-bank describe the new key setup.

**Tech Stack:** GitHub Actions (bash), Wrangler via `uv run pywrangler`, Python 3.13 / pytest.

**Spec:** Bounded design approved in chat on 2026-10-18 (no spec file). Summary: merge, don't rebase (the branch is public and already uses merge commits); one looped sync step; docs fixes from the audit (AssemblyAI §4, README row, rotation note, `Retry-After` comment); drop "reported by / per Rahil Desai" wording while keeping each source and date.

## Global Constraints

- Work only in the worktree `.claude/worktrees/feat+arc-llm-client` on branch `feat/arc-llm-client`; push only that branch.
- Commits list only Rahil as author; no `Co-Authored-By` trailers.
- Never print, echo, or pass a secret value on a command line; secrets go to Wrangler through stdin.
- Do not run `backend/scripts/deploy.sh` or any manual deploy. The sync step first runs on the deploy after #11 merges to `main`.
- Decision sources keep a date and origin (e.g. "Team agreement, 2026-10-10"), without "reported by Rahil Desai" or "Per Rahil Desai".
- memory-bank edits are exactly the ones listed in Task 4; approving this plan approves them.

## Review Focus

- A secret that is unset or blank must be skipped with a warning, never sent as an empty value (Task 3 self-check).
- One secret set and the other blank: the set one is still synced; the loop must not stop at the first skip (Task 3 self-check).
- Conflict resolution must keep every line unique to each side: `main`'s PR #18/#23 memory-bank entries, the ARC entries, and the AssemblyAI entries (Task 1 and Task 2 grep checks).
- `.dev.vars.example` must list `ARC_API_KEY`, `ASSEMBLYAI_API_KEY`, and `SUPABASE_SECRET_KEY` (Task 2 grep check).
- After a secret is rotated, the Worker keeps the old key until a backend deploy runs (documented in Task 4, not automated).

---

### Task 1: Merge `origin/main` into PR #11

**Files:**
- Modify (conflict): `memory-bank/decisions-and-open-questions.md`
- Auto-merged: everything else from `main` (PR #18, PR #23)

- [ ] **Step 1:** `git fetch origin && git merge origin/main`. Expected: one conflict, in `memory-bank/decisions-and-open-questions.md`.
- [ ] **Step 2:** Resolve by keeping both sides' entries in date order (newest first, matching the file). No wording changes yet.
- [ ] **Step 3:** Check nothing was dropped: every `^##`/`^###` heading in `git show origin/main:memory-bank/decisions-and-open-questions.md` and in `git show HEAD:memory-bank/decisions-and-open-questions.md` appears in the resolved file; `grep -c '<<<<<<<\|>>>>>>>' ` returns 0.
- [ ] **Step 4:** `cd backend && uv sync --locked && uv run pytest`. Expected: all pass.
- [ ] **Step 5:** `git commit --no-edit` (merge commit).

### Task 2: Merge `feat/assemblyai-access` into PR #11

**Files:**
- Modify (conflict): `backend/.dev.vars.example`, `memory-bank/active-context.md`, `memory-bank/decisions-and-open-questions.md`, `memory-bank/progress.md`
- Added by the merge: `backend/scripts/assemblyai_probe.py`, `backend/tests/test_assemblyai_probe.py`, `docs/integrations/assemblyai.md`, `docs/superpowers/{specs,plans}/2026-10-10-assemblyai-access*.md`

- [ ] **Step 1:** `git merge feat/assemblyai-access`. Expected conflicts: the four files above.
- [ ] **Step 2:** `.dev.vars.example`: one shared three-line header, then sections in this order, each separated by a blank line: ARC (key plus commented overrides), AssemblyAI (`ASSEMBLYAI_API_KEY=` with its comment), Supabase (the existing `SUPABASE_SECRET_KEY` block).
- [ ] **Step 3:** memory-bank files: keep both sides' lines; the progress table keeps one row per area.
- [ ] **Step 4:** Check: `grep -c '^ARC_API_KEY=\|^ASSEMBLYAI_API_KEY=\|^SUPABASE_SECRET_KEY=' backend/.dev.vars.example` prints 3; no conflict markers in the repo (`git grep -n '^<<<<<<<\|^>>>>>>>'` prints nothing).
- [ ] **Step 5:** `cd backend && uv run pytest`. Expected: all pass, including `test_assemblyai_probe.py` and the ARC tests.
- [ ] **Step 6:** `git commit --no-edit`.

### Task 3: Sync both API keys to the Worker

**Files:**
- Modify: `.github/workflows/backend-deploy.yml` (step "Sync ARC_API_KEY to the Worker")

- [ ] **Step 1:** Rename the step to `Sync API keys to the Worker`; `env:` gets `CLOUDFLARE_API_TOKEN`, `ARC_API_KEY: ${{ secrets.ARC_API_KEY }}`, `ASSEMBLYAI_API_KEY: ${{ secrets.ASSEMBLYAI_API_KEY }}`; keep the two comment lines; `run:` becomes:

```bash
for name in ARC_API_KEY ASSEMBLYAI_API_KEY; do
  if [ -z "${!name}" ]; then
    echo "::warning::$name secret not set; skipping"
    continue
  fi
  printf '%s' "${!name}" | uv run pywrangler secret put "$name"
done
```

- [ ] **Step 2: Self-check the loop** with a stub `uv` (no network, fake values): extract the `run:` block into a scratchpad script and run it with `uv() { echo "put $4 <- $(wc -c | tr -d ' ') bytes"; }; export -f uv`:
  - `ARC_API_KEY=abc ASSEMBLYAI_API_KEY=` → `put ARC_API_KEY <- 3 bytes`, then the `ASSEMBLYAI_API_KEY` warning.
  - `ARC_API_KEY= ASSEMBLYAI_API_KEY=wxyz` → the ARC warning, then `put ASSEMBLYAI_API_KEY <- 4 bytes`.
- [ ] **Step 3:** `uvx --from actionlint-py actionlint .github/workflows/backend-deploy.yml`. Expected: no output, exit 0.
- [ ] **Step 4:** Commit `ci: sync ASSEMBLYAI_API_KEY to viva-dev-api alongside ARC_API_KEY`.

### Task 4: Docs and memory-bank

**Files:**
- Modify: `docs/integrations/assemblyai.md` (§4 Key arrangement), `docs/integrations/arc-llm.md` (§4 first bullet), `backend/README.md`, `backend/src/llm/arc_client.py:214` (comment only), `docs/superpowers/specs/2026-10-10-assemblyai-access-design.md`, `docs/superpowers/plans/2026-10-10-assemblyai-access.md`, `memory-bank/decisions-and-open-questions.md`, `memory-bank/active-context.md`, `memory-bank/progress.md`

- [ ] **Step 1: `assemblyai.md` §4.** Heading line becomes `Team agreement, 2026-10-10:`. Replace the `.dev.vars`-only bullet and the "deployed Worker has no AssemblyAI key" bullet with: the key is stored as the `ASSEMBLYAI_API_KEY` GitHub Actions secret (added 2026-10-14) and `backend-deploy.yml` copies it to `viva-dev-api` on each backend deploy from `main`; no Worker code reads it yet; for local runs each member keeps a copy in `backend/.dev.vars`; after rotating the key, update the secret and run "Backend deploy" manually (workflow_dispatch) so the Worker gets it.
- [ ] **Step 2: `arc-llm.md` §4.** "Per Rahil Desai, the course instructor and ARC approved…" → "The course instructor and ARC approved…"; add the same one-line rotation note.
- [ ] **Step 3: `backend/README.md`.** After the ARC section, add a short "AssemblyAI" paragraph if the merge did not bring one, with `ASSEMBLYAI_API_KEY` (none; required by `scripts/assemblyai_probe.py --live`), and change the deploy sentence to say the workflow copies both `ARC_API_KEY` and `ASSEMBLYAI_API_KEY` secrets to the Worker.
- [ ] **Step 4: `arc_client.py:214` comment** → `# ARC documents error.retry_after_s in the body; falls back to the Retry-After header.`
- [ ] **Step 5: Attribution wording.** In the AssemblyAI spec and plan, `assemblyai.md`, and memory-bank: "reported by Rahil Desai on 2026-10-10" → "2026-10-10"; "(reported by Rahil Desai)" → removed; "Reported by Rahil Desai: the course instructor…" → "The course instructor…"; "Per Rahil Desai (2026-10-14), VIVA uses…" → "As of 2026-10-14, VIVA uses…". Facts about whose account holds a key stay.
- [ ] **Step 6: memory-bank content.** `decisions-and-open-questions.md` AssemblyAI entry: add "Stored as the `ASSEMBLYAI_API_KEY` GitHub Actions secret (2026-10-14); PR #11 copies it to the Worker on deploy." `active-context.md` AssemblyAI line: "merged into PR #11 (2026-10-18) with the ARC work; key synced to the Worker on deploy." `progress.md` AssemblyAI row: status "in PR #11 (open)".
- [ ] **Step 7:** Check: `git grep -n -i 'reported by rahil\|per rahil'` prints nothing; `cd backend && uv run pytest` passes (comment-only code change).
- [ ] **Step 8:** Commit, including this plan file, `docs: document AssemblyAI key sync and drop reporter attributions`.

### Task 5: Push and update PR #11

- [ ] **Step 1:** Review `git diff --stat origin/feat/arc-llm-client..HEAD` and `git log --format='%an %s' origin/feat/arc-llm-client..HEAD`: no personal AI config, no `.dev.vars`, only Rahil as author, no `Co-Authored-By`.
- [ ] **Step 2:** `git push origin feat/arc-llm-client`.
- [ ] **Step 3:** `gh pr edit 11` — title mentions ARC and AssemblyAI access; body adds an AssemblyAI section (probe, docs, key sync) and the note that both sync steps first run on the deploy after merge.
- [ ] **Step 4:** `gh pr view 11 --json mergeable,mergeStateStatus,headRefOid`: `mergeable` is `MERGEABLE`, `headRefOid` equals local `HEAD`.
- [ ] **Step 5:** Bind PR #11 with the ccd_pr tools (`get_status`, then `bind_pr` if needed) and read its checks; report each workflow's conclusion only for the pushed HEAD SHA. Anything still pending is reported as unverified; no self-scheduled polling.
