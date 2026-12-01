# Task 18.7 Design Document As Built: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Update the Overleaf design document so that Sections 2–4 match `main`, and add Section 6, "Changes from the original design".

**Architecture:** Edit `main.tex` outside the repo. Every claim is checked against a file on `origin/main`. Rahil compiles in Overleaf, and the PDF lands in the repo in one PR.

**Tech Stack:** LaTeX (article, tikz, booktabs, xltabular), Overleaf, git.

**Spec:** `docs/superpowers/specs/2026-11-30-design-doc-as-built-design.md`

## Global Constraints

- Source file: `~/projects/VIVA-design-doc-src/main.tex` (Overleaf zip, 2026-11-30 18:40). Keep a pristine copy at `main.orig.tex` for diffing.
- Facts come from `git show origin/main:<path>`, never from `memory-bank/` prose.
- A role is named only after reading its check. Otherwise group endpoints by job, with no roles.
- Versions come from package files and are written as ranges. PostgreSQL is "targeted 15", not verified.
- `GET /ExamStatistics` is "built" only if PR #108 is merged at hand-off; otherwise "pending (PR #108)".
- Section 5 sketches stay unchanged. Notes go only under figures that show something that does not exist.
- Keep en dashes in ranges. No student data, no secret names or values beyond what the repo already documents.
- Authors unchanged. Date: "December 2026 (updated)".

## Review Focus

- A stale term survives in Sections 2–4 (AssemblyAI, Cloudflare Queues, Flask, `/Login`): the check in Task 5 fails.
- An endpoint role guessed rather than read: every role named in 2.3/2.4 has a file:line in `facts.md`.
- A LaTeX environment is left unbalanced and Overleaf fails to compile: the balance check in Task 5.
- Preview-only features (chair section comparison) described as shipped: Task 5 greps for them and reads the sentence.
- The Overleaf upload overwrites a teammate's edit: the History check in Task 6.

---

### Task 1: Fact sheet

**Files:**
- Create: `~/projects/VIVA-design-doc-src/facts.md` (working notes, not committed)

- [ ] **Step 1:** For each endpoint the doc will name, record the method and path, the role check (`backend/src/controllers/*.py` `require_account_role`, or the `viva_*` SQL function in `database/viva_schema.sql` and what it checks), and the file:line.
- [ ] **Step 2:** View the six sequence-diagram PNGs (`viva_api_login.drawio.png`, `create_assignment.drawio.png`, `student_submission.drawio.png`, `grader-queries.drawio.png`, `grader-picks-submission.drawio.png`, `grader-submits-score.drawio.png`). List anything each one shows that does not exist on `main`.
- [ ] **Step 3:** Record versions from `backend/pyproject.toml`, `frontend/package.json`, `e2e/package.json`, `database/package.json`, and the worker models (`services/transcriber`, `services/grader`, `backend/src/llm/grading.py`).
- [ ] **Step 4:** Check PR #108's state: `gh pr view 108 --json state`.

Done when every fact the doc will state has a source line in `facts.md`.

### Task 2: Sections 1–2 (components)

**Files:** Modify `main.tex:23-248`

- [ ] **Step 1:** `cp main.tex main.orig.tex`
- [ ] **Step 2:** Table 1:
  - Transcription row: WhisperX worker on CS Launch.
  - AI row: ARC grading worker on CS Launch, `gpt-oss-120b`.
  - Replace "Job Queue" with "Worker job endpoints (pull)".
  - Add a GHCR image row in CI/CD.
- [ ] **Step 3:** 2.2: the views as routed in `frontend/src/App.tsx`. Voice commands are confirmed in a preview before saving.
- [ ] **Step 4:** 2.3: services grouped by job with the endpoints from Task 1. Roles only where Task 1 has a source. The internal worker routes use a shared secret.
- [ ] **Step 5:** 2.4:
  - Supabase sign-in from the frontend (no `POST /Login`).
  - Account roles: student, instructor, admin.
  - Course roles: student, TA, instructor.
- [ ] **Step 6:** 2.5: table groups from `database/viva_schema.sql`, including grading jobs, grader intervals, summary drafts, grade approvals and the append-only audit log.
- [ ] **Step 7:** 2.6: the two R2 buckets; upload through `/UploadUrl` then `/CompleteUpload`.
- [ ] **Step 8:** 2.7:
  - Retitle to "Transcription Worker (WhisperX on CS Launch)".
  - Pull flow and status flow (`uploaded → transcribing → ready_for_grading`, or `error` after 3 attempts).
  - Diarization with 2 speakers.
- [ ] **Step 9:** 2.8:
  - The API queues a grading job, and the CS Launch worker calls ARC.
  - Citation checker rules: the segment exists, belongs to this submission, is student speech, has no duplicates, and any score above zero needs evidence.
  - A criterion that fails is `unsupported`.
- [ ] **Step 10:**
  - 2.9: preview and confirm.
  - 2.10: approval lock, then `GET /ExportGrades`.
  - 2.11: the workflows from `.github/workflows/`, with E2E run manually.
  - 2.12: steps updated to match.
- [ ] **Step 11:** New 2.13, "Review and Analytics Features": double grading, grader agreement (quadratic-weighted kappa), disagreement review, TA drift, draft summaries, student feedback, dashboard (with the PR #108 rule). Chair section comparison is a preview only.

### Task 3: Section 3 (resources)

**Files:** Modify `main.tex:249-382`

- [ ] **Step 1:** Update the version cells from Task 1 (ranges).
- [ ] **Step 2:** Replace the two AssemblyAI rows with WhisperX `large-v3` and pyannote `speaker-diarization-community-1`. Keep the "why" sentences true: self-hosted, so recordings stay on university infrastructure.
- [ ] **Step 3:**
  - Replace the Cloudflare Queues row with "CS Launch (Kubernetes)".
  - Add GHCR and PGlite.
  - ARC model becomes `gpt-oss-120b`.
  - Remove Postman.
  - Docker: worker images only.

### Task 4: Section 4 (architecture)

**Files:** Modify `main.tex:383-449`

- [ ] **Step 1:** Replace Figure 1's `\includegraphics` with a `tikzpicture`:
  - Browser (React) → Pages, and Browser → API (FastAPI Worker).
  - API → Supabase (Auth, Postgres), API → R2, Browser ↔ R2 (presigned).
  - CS Launch transcriber and grader → API (pull).
  - Grader → ARC.
  Caption: "VIVA architecture as built." Add `\label{fig:architecture}`.
- [ ] **Step 2:** In 4.1:
  - Flask → FastAPI on Cloudflare Workers.
  - `Figure ??` → `Figure~\ref{fig:architecture}`.
  - The external components now include the CS Launch workers.
- [ ] **Step 3:** Under each sequence figure that Task 1 flagged, add one italic line: "As built: …". Leave the figures as they are.

### Task 5: Section 6 and static checks

**Files:** Modify `main.tex` (before `\end{document}`, after Section 5)

- [ ] **Step 1:** Add `\section{Changes from the original design}` with a `tabularx` table (Planned | Built | Why | PR). Rows: AssemblyAI→WhisperX, Queues→pull endpoints, ARC called from CS Launch (VPN), `POST /Login`→Supabase client sign-in, architecture figure redrawn, reach features added, chair view preview only.
- [ ] **Step 2:** Date → `December 2026 (updated)`.
- [ ] **Step 3:** Run the stale-term check. Expected: no output.

```bash
awk '/\\section\{Changes from the original design\}/{exit} {print}' main.tex | grep -nE 'AssemblyAI|Cloudflare Queues|Flask|/Login|Enter Caption|Figure \?\?'
```

- [ ] **Step 4:** Run the balance check. Expected: each environment's begin and end counts are equal.

```bash
grep -oE '\\(begin|end)\{[a-z*]+\}' main.tex | sed -E 's/\\(begin|end)//' | sort | uniq -c
```

- [ ] **Step 5:** `grep -n 'comparison' main.tex`. Each match says preview only.
- [ ] **Step 6:** `diff main.orig.tex main.tex`. Every added fact maps to `facts.md`.

### Task 6: Hand-off and PR

- [ ] **Step 1:** Rahil checks Overleaf History for edits after 2026-11-30 18:40. If there are any, download the source again and merge it into `main.tex`.
- [ ] **Step 2:** Rahil uploads `main.tex` to Overleaf and recompiles. Compile errors come back and get fixed in `main.tex`.
- [ ] **Step 3:** Download the PDF to `docs/VIVA_Design_doc.pdf` in `~/projects/VIVA-design-doc` (branch `docs/design-doc-as-built`).
- [ ] **Step 4:** Commit the PDF, spec and plan (author Rahil only):

```bash
git add docs/VIVA_Design_doc.pdf docs/superpowers/specs/2026-11-30-design-doc-as-built-design.md docs/superpowers/plans/2026-11-30-design-doc-as-built.md
git commit -m "docs: update the design document to match what was built (18.7)"
```

- [ ] **Step 5:** Push and open the PR only after Rahil's OK.
