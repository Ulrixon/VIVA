# Task 13.6 — Compare AI suggested scores with hand grades on mock exams

## 2026-11-26 — Tooling (branch `feat/task-13-6-ai-vs-hand-grades`, from main `bc425e0`)

Decisions (user, 2026-11-26)
- Data: team-recorded mock exams graded in VIVA (hosted), not the 10.6 YouTube logs.
- No in-app page for now. Recommendation given: an evaluation report like 10.6 (`eval/`), no schema/backend/UI changes, so no conflicts with the many open PRs. 20.3 also has no UI. User may revisit.

Facts
- Hosted check (user ran a read-only query, 2026-11-26): exam 1 "Sample: Binary Search Trees Oral Exam" and exam 17 "Binary Search Trees – Oral Check 1" each have 2 submissions with both AI suggestions and hand scores; exam 20 (E2E) has no AI. That query's accepted/overridden counts were inflated by a join and are not usable.
- Since 13.5 graders see AI suggestions while scoring, and Accept copies the AI score, so hand scores are not independent. The report splits All / Excluding Accept / Blind (score saved before the first suggestion).

Built
- `eval/ai_grading/export.sql`: read-only export for chosen exam IDs (no names, emails, comments, rationales; graders as grader_N). AI score = linked suggestion, else newest.
- `eval/ai_grading/agreement.py`: imports `backend/src/services/grader_agreement_stats.py` (20.3) with the AI as grader "ai", adds mean signed gap (AI − hand) and a data/coverage table.
- Tests: `eval/ai_grading/test_agreement.py` (10, includes the 20.3 contract example numbers); `database/tests/ai_grading_export.integration.test.mjs` (4, runs export.sql on the schema).

Verification (local, synthetic only)
- unittest 10 pass; new database test 4 pass; PGlite export → CSV → agreement.py end to end produced the report.

Open
- Export of exams 1 and 17 not run yet (user runs export.sql in the SQL Editor). Only ~4 submissions: a preliminary result only.
- More blind-graded mock exams needed from the team for meaningful numbers.

## 2026-11-26 — Hand-grading sheet (user decision)

- Decision (user): keep it simple; re-grade exam 17 by hand and compare with the AI. Reason given by me for a sheet instead of re-grading in VIVA: one score per grader and criterion (re-grading overwrites), the grading page shows AI suggestions since 13.5 (not blind), and approved exams are locked.
- `agreement.py --template` prints a blank sheet (no AI or saved scores); `--hand sheet.csv` compares the sheet with the export's AI scores (one "Hand-grading sheet" group). `export.sql` default is now exam 17.
- Tests: unittest 15 pass; database export test 4 pass.

## 2026-11-26 — First result (exam 17)

- Fact: Supabase SQL Editor exports NULL as the text `null`; `agreement.py` now treats it as empty (test added; unittest 16 pass).
- Result: user re-graded exam 17 (2 submissions × 4 criteria, 10 pts each) in the sheet. AI matched 6/8; only Q2 differed (AI 10 vs hand 7 on both). Mean gap 0.75, AI − hand +0.75, totals 31 vs 28. Kappa 0 is not meaningful: identical scores on both submissions (no spread). Written up in `eval/ai_grading/RESULTS.md`.
- Open: confirm the two submissions are different recordings; check AI rationale for Q2; more blind-graded mock exams with varied quality.
- Fact (user, 2026-11-26): submissions 72 and 73 are the same video submitted twice. RESULTS.md counts 1 recording: AI matched 3/4 criteria (Q2 AI 10 vs hand 7), totals 31 vs 28. The two AI runs (11-22, 11-24) on the same video gave identical scores: consistent across runs.
