# Task 17.2 — Dashboard API endpoint (Rahil Desai)

## 2026-11-26 (branch `feat/dashboard-api`, from main `0b20885`)

Facts
- `GET /ExamStatistics?exam_id=` calls `viva_exam_statistics` (schema section 34, 17.1, Anil Kommineni, PR #102) and returns its reply unchanged, with `Cache-Control: no-store`. Consumer: `frontend/src/lib/examStatistics.ts` (17.3, Wei-Ju Li, PR #105), whose path and shape it keeps. Contract: `docs/api/exam-statistics-contract.md`.
- Access: the route admits instructor and admin accounts (students get 403 before any database call). The SQL then requires an instructor enrollment in the exam's course, so a TA, another course's instructor or a non-teaching admin gets 403 (PT403), and an admin enrolled as the course's instructor gets the statistics, as `docs/Roles and Permissions.pdf` §4 says.
- Errors: PT401→401, PT403→403, PT404→404 `exam_not_found`, PT422→422; anything else, an unreachable database or a reply that fails the strict schema (`schemas/exam_statistics.py`: no extra fields, no type coercion, matching `exam_id`) → 503. The backend doesn't re-check cross-field sums; the consumer's parser does that.
- Files: `backend/src/{controllers,repositories,schemas,services}/exam_statistics.py`, `app.py`, `tests/test_exam_statistics.py`, `tests/test_route_guards.py`. No SQL or frontend change.
- Design: `docs/superpowers/specs/2026-11-26-exam-statistics-api-design.md`; plan: `docs/superpowers/plans/2026-11-26-exam-statistics-api.md`.

Decisions
- Ruling: route name `/ExamStatistics`, chosen by Rahil Desai on 2026-11-26. It matches the merged 17.3 consumer and the 17.1 contract. §4.4 marks `/DashboardStats*` as proposed and not yet in the API specification (as with `/ExportCanvasCsv*`, which shipped as `/ExportGrades`). The §4.4 row can be updated to the shipped name.
- Admin access is not open: it follows §4.4 plus §4's rule for admins who teach. Fixed 2026-11-26 on this branch: the route guard had refused every admin account.

Dependencies
- Dependency: apply schema section 34 to hosted Supabase — team go-ahead, schema owner Anil Kommineni. Until then the deployed route returns 503.

Verification (2026-11-26, local)
- `backend`: `uv run pytest -q` 1901 passed (after the admin fix). No SQL change, so `database` tests weren't run.
- Pushed; PR #108 open. CI and deployment: see the PR.
