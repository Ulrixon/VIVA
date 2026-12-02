# Task 17.2: Dashboard API endpoint (`GET /ExamStatistics`) — design

Sprint 5, owner Rahil Desai. Size: small change (short design).

## Intent
The class dashboard page (17.3, Wei-Ju Li, PR #105, merged) calls `GET /ExamStatistics?exam_id=` and currently shows its 404 message. 17.2 adds that route on the backend. It returns the reply of `viva_exam_statistics` (17.1, Anil Kommineni, PR #102, schema section 34) without changing it, so the page can show it.

## Goals
- `GET /ExamStatistics?exam_id=<positive bigint>` returns the section 34 reply unchanged (snake_case keys, decimal strings), with `Cache-Control: no-store`.
- Access: instructor and admin accounts reach the SQL, which requires an instructor enrollment in the exam's course. Students get 403 from the route guard. A TA, another course's instructor, or an admin who doesn't teach the course gets 403 from PT403. An admin enrolled as the course's instructor gets the statistics (`docs/Roles and Permissions.pdf` §4: admins have no course access by default; an admin who teaches gets it through an instructor enrollment).
- Errors follow `docs/api/exam-statistics-contract.md`: PT401→401 (`WWW-Authenticate: Bearer`), PT403→403, PT404→404 with code `exam_not_found`, PT422→422. Any other database error, an unreachable database or a reply that doesn't match the schema returns 503, with no database text echoed back.
- A bad `exam_id` (missing, 0, non-numeric, over bigint) is a 422 before the database is called.

## Non-goals
- No new statistics, reshaping or recomputation in Python (they would duplicate the SQL and change the shape 17.3 expects).
- No SQL or frontend changes. No caching.

## Approaches (Rahil picked A, 2026-11-26)
- **A. Strict shape check, then pass-through (picked).** A `Strict` (extra-forbidden) pydantic model of the contract's fields, types, ID/UUID/decimal patterns and nullability, plus `exam_id` equal to the request. On a mismatch the route returns 503, otherwise the reply as received. The consumer's parser already checks cross-field sums and counts, so the backend doesn't repeat them. This is the house convention: every `viva_*` route validates the database reply.
- B. Thin pass-through: checks only that the reply is an object with a matching `exam_id`. Rejected because an unexpected field, such as extra student data, would reach the browser.
- C. Recompute in Python: rejected (see Non-goals).

## How it's built
Copy `/TaDrift` and `/GraderAgreement`: `controllers/exam_statistics.py`, `repositories/exam_statistics.py` (PostgREST RPC `viva_exam_statistics`, a `CODES` table whose messages match section 34), `schemas/exam_statistics.py`, `services/exam_statistics.py`. Register the router in `app.py`. Tests: `tests/test_exam_statistics.py`, with cases in the style of `test_grader_agreement.py`, a check that the passed-on messages match section 34, and an instructor-and-admin entry in `tests/test_route_guards.py`. Task note `memory-bank/tasks/task-17-2-dashboard-api.md`.

## Decisions
- Ruling: route name `/ExamStatistics` — it matches the merged 17.3 consumer (`STATISTICS_PATH`) and the 17.1 contract; §4.4 marks `/DashboardStats*` as proposed and "not yet in the API specification", and other starred names shipped under their own names too (`/ExportCanvasCsv*` is `/ExportGrades`) — if the spec owner wants `/DashboardStats`, it means renaming this route and 17.3's `STATISTICS_PATH`, and updating the §4.4 row. Chosen by Rahil Desai on 2026-11-26.
- Admin access follows §4.4 ("No", meaning 403) together with §4's rule for admins who teach. This is not open. Updated 2026-11-26: the first version blocked every admin account at the route guard, which also refused an admin enrolled as the course's instructor.

## Dependencies
- Dependency: apply schema section 34 to hosted Supabase — team go-ahead, schema owner Anil Kommineni. Until then the deployed route returns 503.

## Left to the builder
Model field limits (string lengths, list sizes) follow the consumer parser: title up to 255 characters, email up to 320, at most 100 criteria and 2,000 students.
