# Task 12.2 — SubmitScore saves marked intervals (Rahil Desai)

## 2026-11-20
- `viva_score_submit` (schema section 21) takes `p_intervals jsonb DEFAULT NULL`: a list replaces the caller's `grader_intervals` rows for the submission in the same transaction as the score, after every existing check; `NULL` keeps them. Invalid items: PT422 `Intervals are invalid for this submission`. The old 9-argument signature is dropped so a rerun leaves one function.
- Backend: optional `ScoreRequest.intervals` (≤ 100; `0 ≤ start_ms < end_ms ≤ 2147483647`; note ≤ 500). `p_intervals` is sent only when `intervals` is given, so saves without intervals work before hosted has the new section 21.
- Frontend: `withIntervals` (`frontend/src/lib/graderIntervals.ts`) adds the 11.8 browser draft to every score save in `GradingWorkspace.tsx`. The draft is kept. No draft in this browser: `intervals` left out. A draft emptied here (2026-11-20 fix): sent as `[]`, clearing the saved marks.
- Tests: database 220, backend 1383, frontend 2364; oxlint, tsc, build pass. [PR #78](https://github.com/Ulrixon/VIVA/pull/78) open, Anil Kommineni requested as reviewer. Not merged; no deploy; pre-PR check not run.
- Decision (Rahil Desai, 2026-11-20): Rahil writes the section 21 change and Anil Kommineni (schema owner) reviews it.
- Design approved by Rahil Desai (2026-11-20): omitted `intervals` keeps saved rows; interval changes add no audit row.
- Open decision: reading saved intervals back (for example in `GET /SubmissionWorkspace`) — interim: marks stay per browser; a browser that never held the draft can't clear or see them.
- Dependency: apply section 21 to hosted before or right after merge — Anil Kommineni / Rahil Desai. Until then, hosted saves that include intervals fail.
- Not verified: browser walkthrough, a real PostgREST call, hosted.

## 2026-11-21 — Interval changes are audited (task 12.5, Anil Kommineni, uncommitted on `main`)
- Supersedes "interval changes add no audit row" above. Decision (Anil Kommineni, schema owner and 12.5 owner): the score's audit row records the caller's intervals before and after (`old_value.intervals`, `new_value.intervals`, items `{start_ms, end_ms, criterion_id, note}` in time order) whenever `intervals` is sent. Reason: 12.5 requires every grading action in the audit log.
- `viva_score_submit` (section 21) now replaces the intervals before writing the audit row; same signature, so backend and frontend are unchanged. Without `intervals` the row has no `intervals` key; `old_value` is null only for a first score that sent no intervals.
- Tests: database 222 (2 new), backend 1383. Not applied to local or hosted Supabase. `docs/api/submit-score-contract.md` step 8 updated. Rahil to be told.
