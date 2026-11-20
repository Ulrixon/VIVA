# Task 12.3 score controls — AI task continuity

Branch `feat/task-12-3-score-controls`, built on `feat/task-11-8-grader-intervals` (PR #64). Not committed; the user commits and pushes.

## 2026-11-18 — Main synchronization

- After the user pushed the 11.8 main merge (`9144735`, contains main `a38f544`), the 12.3 branch was fast-forwarded to it and the stashed 12.3 work restored.
- Conflicts: `GradingWorkspace.tsx` (kept 11.6's context fields and 12.3's `GradingScoreControls` rubric), `GraderIntervalsPanel.test.tsx` (both new context fields and `myScores`/`aiSuggestions`). Shared memory files reset to main's version; the 12.3 entries moved here verbatim, per the new `memory-bank/README.md` rule.
- `GradingScoreControls.test.tsx` context gained 11.6's new required fields.
- Checks on the synced tree: 2,257 frontend tests, 1,339 backend tests, tsc, oxlint, production + all-preview builds, 12 guards. Real Chrome on the dev server (synthetic preview): A accepts the suggestion; Accept disabled without one; J moves; 7/5 refused; Enter overrides; C + Ctrl+Enter annotates; 11.6 "Current" row and 11.8 Mark start still work beside the controls; reload shows "Scored 2 of 2 · 12 / 15"; Student 05 read-only; no overflow at 1280/375; no page errors.
- Pending: user commits, pushes and opens the PR (base `feat/task-11-8-grader-intervals`); backend deploy for hosted read-back; tell Cheng-Shun (11.5 route and rubric panel changed; PR #67 11.7 also edits them), Rahil and Anil (score read-back done here).

## 2026-11-18 — Hosted check

- User ran a read-only `pg_proc` query in the Supabase SQL Editor: `viva_score_submit` (schema section 21) exists on hosted. So hosted `POST /SubmitScore` should save once called with a grader token (route already live: 401 without token). Not yet exercised end to end on hosted.
- An anon-key RPC probe from the assistant was blocked by the auto-mode permission check; not retried.

## History moved from shared files

### From `active-context.md`

## 2026-11-13 — Task 12.3: Accept / Override / Annotate with shortcuts

- Branch `feat/task-12-3-score-controls` created from `feat/task-11-8-grader-intervals` (PR #64, open) because both change `GradingWorkspace`. Local main = origin/main `effe72b` on 2026-11-13.
- Backend: `GET /SubmissionWorkspace` now also returns `my_scores` and `ai_suggestions` (see decisions 2026-11-13; contract updated). Must be deployed for hosted reload to show scores.
- Frontend: `GradingScoreControls` replaces the plain rubric panel once data loads and `workspaceApi.submitScore` exists; controls on the selected criterion, saved-score line on the others, totals and key list under the heading. `lib/gradingScores.ts` builds/validates requests and replies. Demo backend: one suggestion on criterion 9001 for ready/graded/approved submissions; scores kept in localStorage `viva:demo-scores:v1:<actor>`.
- Intervals (11.8) are not sent with scores yet: `ScoreRequest` on the backend forbids extra fields until 12.2 adds `intervals`.
- Voice-to-score integration (14.x) still deferred; the typed shortcuts are separate.

### From `progress.md`

## 2026-11-13 — Task 12.3 score controls (branch `feat/task-12-3-score-controls`, from 11.8 branch `2521bf7`, uncommitted)

| Check | Result |
| --- | --- |
| Frontend tests | 2,133 pass (new: `gradingScores`, `GradingScoreControls`, workspace API submit/parse, demo scores) |
| Backend tests | 1,160 pass (10 new in `test_submission_workspace.py`) |
| tsc, oxlint | Clean |
| Production + all-preview builds, 12 guards | Pass |
| Real Chrome, dev server, preview (synthetic) | `A` accepts suggestion; Accept disabled without one; `J`/`K` move; `O` + out-of-range refused, `Enter` overrides; `C` + `Ctrl+Enter` annotates; reload keeps scores; approved read-only; no overflow at 1280/375; no page errors |

Pending: user commits/pushes/opens PR (base: 11.8 branch or main after #64 merges); backend deploy for hosted read-back; tell Cheng-Shun (11.5 route changed), Rahil and Anil (read-back done in 12.3).

### From `decisions-and-open-questions.md`

## 2026-11-13 — Task 12.3: saved scores and AI suggestions read through /SubmissionWorkspace

- Decision (user, 2026-11-13): no sprint task owned reading saved scores, so 12.3 adds `my_scores` (caller's own rows only, blind per 20.2) and `ai_suggestions` (newest supported per criterion) to `GET /SubmissionWorkspace`. No schema change, no new endpoint. Reason: smallest change that reuses 11.5's access check.
- Decision (user): Accept is enabled only when a supported AI suggestion exists; no suggestions exist until 13.1–13.3. Reason: the schema defines `accepted` as "kept the AI suggestion".
- Shortcuts chosen: A accept, O override (score box, Enter saves), C comment (Ctrl/⌘+Enter annotates), J/K next/previous; ignored while typing.
- Open: comment length (frontend caps at 4000; backend has no limit). 409 does not tell "approved" from "another grader" because the API client drops the error `code`.

## 2026-11-20 — Merge main into PR #74 (conflicts with PR #67, task 11.7)

- Fact: after #67 (11.7 cited-evidence navigation) merged, #74 conflicted in `GradingRubricPanel.tsx`, `GradingWorkspace.tsx` and `GraderIntervalsPanel.test.tsx`. Both sides added a slot under the rubric heading (12.3 `summary`/`renderScore`, 11.7 `evidence`).
- Resolution: the rubric panel takes all three props and shows evidence status, then the score summary. The workspace builds the evidence status once and passes it to the plain rubric panel or to `GradingScoreControls` (new optional `evidence` prop, passed through). Reason: keep 11.7's status visible in scoring mode.
- Non-conflict type fixes: `GradingScoreControls.test.tsx` context adds `refreshCriterionEvidence`; `CriterionEvidencePreview.tsx` demo workspace adds `myScores: []`, `aiSuggestions: []`. New test checks the evidence slot in scoring mode.
- Verification (local): frontend 2,362 tests, tsc, oxlint, production + all-preview builds, 12 guards pass; backend 1,370 pass. No browser check of the merged page.
