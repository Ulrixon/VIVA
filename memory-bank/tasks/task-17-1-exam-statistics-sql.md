# Task 17.1: dashboard SQL (Anil Kommineni)

## 2026-11-26 (branch `dashboard-queries`, from `d5d84dd`, uncommitted)

Facts
- Schema section 34: `viva_exam_statistics(p_actor_id, p_exam_id)`, server-only (service_role), STABLE, no audit row. One jsonb reply for the 17.2 endpoint: summary, distribution (10 percent bands), criteria, review_time, ai_assist, students.
- Access like `viva_grader_agreement`: PT401/PT422/PT404, and PT403 for anyone who isn't an instructor in the exam's course (TAs get 403, as the 17.2 acceptance criteria require).
- Counting rules match the export without requiring approval: the active submission of actively rostered students; graded = the main grader has scored every rubric criterion. Review time = the main grader's `time_spent_ms` on `score.*` audit rows. AI-assist = main-grader scores with a supported suggestion and with `ai_suggestion_id`.
- Added index `idx_audit_submission` (partial, `audit_logs.submission_id`).
- Contract for 17.2/17.3: `docs/api/exam-statistics-contract.md`.

Decisions (assistant, 2026-11-26; not yet confirmed by the team)
- Scope is one exam, not a whole course; 17.4 section comparison can call it once per section's exam.
- Nothing graded returns zeros, nulls and `distribution: []`, not an error (17.1 acceptance).
- Population standard deviation; 100% goes in the 90-100 band.

Verification (2026-11-26, local)
- `database`: `npm test` 324 passed, including 14 new tests in `exam_statistics.integration.test.mjs`. The 60-student demo class call takes about 12 ms in PGlite.
- `backend`: `uv run pytest` 1817 passed (no backend change).

Not done
- Not applied to hosted Supabase (needs the team's go-ahead). No API endpoint (17.2) or page (17.3).
- The "under a second" check ran in PGlite, not on hosted Postgres with the real demo data (18.4).
