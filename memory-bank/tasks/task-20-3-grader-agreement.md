# Task 20.3 — Grader agreement per grader pair (Rahil Desai)

## 2026-11-20
- `GET /GraderAgreement?exam_id=` (instructor accounts): score gaps, exact-agreement rate and quadratic-weighted Cohen's kappa for each pair of graders who scored the same criteria of the same submissions, per criterion and overall. Purpose: an instructor checks TAs' consistency before approving grades (12.4). No UI.
- Compares human graders' saved `criterion_scores` only, not ARC suggestions; a score accepted from ARC counts as that grader's score.
- Schema section 29 `viva_grader_agreement`: same checks and codes as `viva_grade_export` (PT401/422/404/403), no approval requirement, read-only, no audit row, `service_role` only. It sits between sections 25 and 26: tests read sections 26–27 as one slice and section 27's migration must end the file.
- Statistics in `backend/src/services/grader_agreement_stats.py`. Kappa weight `((a - b) / max_points)^2`; kappa `null` with fewer than 2 items or no spread; single-item criteria left out of the overall kappa.
- Contract `docs/api/grader-agreement-contract.md`; design `docs/superpowers/specs/2026-11-20-grader-agreement-design.md`.
- Tests: backend 1418, database 220, passed locally. PR #80 open, reviewer Anil Kommineni requested. CI unverified at the time of writing. Not deployed; section 29 not applied to hosted.
- Decision (Rahil Desai): approach A — SQL checks access and returns score pairs; Python computes the statistics (like the grade export).
- Implementation calls, not team-decided: quadratic rather than linear weights (the response names the weighting); no audit row for a read.
- Open decision: who may read grader agreement — course instructors only, also TAs, or as `docs/Roles and Permissions.pdf` defines analytics — interim: instructors enrolled in the course. Anil Kommineni (team chat, 2026-11-20): score overriding is instructor-only when graders disagree; the UX can be revisited.
- Dependency: review of schema section 29 — Anil Kommineni.
- Merge note: PR #75 adds section 28 and its test reads from section 28 to the end of the file; whichever PR merges second rechecks section placement.
