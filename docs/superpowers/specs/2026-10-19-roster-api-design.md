# Roster API: tasks 7.3 and 7.4 (design)

Date: 2026-10-19. Sprint 2 tasks 7.3 and 7.4, owned by Rahil Desai. Implements the roster contract `docs/api/student-list-contract.md` (task 7.1, PR #26, under review): `GET /StudentList`, `POST /UploadStudentList`, `PUT /UpdateStudentList`.

Design approved by Rahil Desai on 2026-10-19. It builds on Anil Kommineni's backend layout in PR #24 (`refactor/backend-layers`, head `e30d9d5`) and still needs Anil's review of the schema additions.

## Sources

- Contract: `docs/api/student-list-contract.md` (PR #26). Its rules, row codes, statuses and negative cases are the requirements; this spec does not restate them.
- `docs/Roles and Permissions.pdf` (PR #7): §3, §4.2, §6.5, §7 cases 15–18.
- PR #24: `database/viva_schema.sql` section 12 (`viva_exam_settings_read`, `viva_exam_settings_save`), `backend/src/{controllers,services,repositories,schemas}/exam_settings.py`, `database/tests/exam_settings.integration.test.mjs`.

## Split

- 7.3: `viva_verified_accounts`, `viva_roster_read`, the add path of `viva_roster_write`, `GET /StudentList`, `POST /UploadStudentList`.
- 7.4: the remove path and revision check of `viva_roster_write`, `PUT /UpdateStudentList`.

One spec and one plan, built in that order.

## SQL (`database/viva_schema.sql`, section 12)

All three functions use `SET search_path = ''`, `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role`, like the exam functions.

### `viva_verified_accounts(p_emails text[]) RETURNS TABLE (email text, user_id uuid)`

- `SECURITY DEFINER`, owned by `postgres`. The only function that reads `auth.users`.
- Returns `lower(u.email)`, `u.id` for `public.users u` joined to `auth.users a` on `id`, where `lower(u.email) = ANY(p_emails)` and `a.email_confirmed_at IS NOT NULL`.

### `viva_roster_read(p_exam_id bigint, p_actor_id uuid) RETURNS jsonb`

- `SECURITY INVOKER`, VOLATILE (default), so the write function's final call sees its own changes.
- Access check, copied from `viva_exam_settings_read` in the same order: `PT401` inactive or missing actor, `PT422` non-positive exam ID, `PT404` no exam, `PT403` not `instructor` in the exam's course.
- Returns `{exam_id, revision, roster}`:
  - `roster`: active `exam_assignments` joined to `users` (`email` lowercased, `full_name`, `status: "active"`) plus pending `roster_invites` (`full_name: null`, `status: "invited"`), sorted by email.
  - `revision`: `md5(COALESCE(string_agg(email || ':' || status, ',' ORDER BY email), ''))`. It changes exactly when entries or statuses change.

### `viva_roster_write(p_exam_id bigint, p_actor_id uuid, p_add text[], p_remove text[], p_expected_revision text) RETURNS jsonb`

`SECURITY INVOKER`. Steps, in one transaction:

1. Access check as in `viva_exam_settings_save`: actor `users` row `FOR SHARE`, exam row `FOR UPDATE` (serializes roster writes per exam), instructor enrollment `FOR SHARE`.
2. `p_add`/`p_remove` NULL is treated as empty. If `p_expected_revision` is not NULL and differs from the current revision, raise `PT409`. POST passes NULL, which also selects partial mode in step 3.
3. Row checks over add entries then remove entries (zero-based `index` in that order). Emails are trimmed and lowercased first.
   - `invalid_email`: longer than 255 characters or not matching `^[^@\s]+@vt\.edu$`.
   - `duplicate_email`: the email already appeared earlier in the same list.
   - `conflicting_entry`: an email in both lists (reported on every such entry in both lists).
   - `ineligible_student`: an add email whose `public.users` account (verified or not) has course role `ta` or `instructor` in this course.
   - Each entry gets at most one code, in the order above. Remove entries get the same normalization, `invalid_email` and `duplicate_email` checks.
   - PUT (revision given), any error: return `{"errors": [{index, code}, ...]}` ordered by index, with no writes.
   - POST (NULL revision): rejected add entries are skipped in step 4 and returned as `rejected` (same shape, `[]` if none); the rest are written.
4. Add, per email:
   - Verified account (`viva_verified_accounts`): insert an `active` assignment, or set a `removed` one to `active` (`added`); already `active` is `skipped`. Then mark any pending invite for this exam and email `claimed` by that account (the contract's missed-invite repair). Course enrollment comes from `trg_enroll_rostered_student`.
   - No verified account: insert a pending invite, `ON CONFLICT (exam_id, email) WHERE status = 'pending' DO NOTHING` (`invited`, or `skipped` if one exists).
5. Remove, per email: the active assignment of the account with that email becomes `removed`, and the pending invite becomes `cancelled`. Either change counts as `removed`; otherwise `skipped`. Submissions and grades are not touched.
6. Return `viva_roster_read(...)` merged with `{added, invited, removed, skipped}`, plus `rejected` on POST.

### SQL tests

`database/tests/roster.integration.test.mjs` (PGlite, own synthetic setup, `auth.users` stub with `email_confirmed_at`). `npm test` runs `tests/*.test.mjs`. Covers:

- Every row of the contract's outcome table, both lists, every row code, the PUT all-or-nothing rule, and POST partial saving (mixed upload, every entry rejected, a duplicate keeps its first occurrence).
- Revision stability and change; `PT409` on a stale revision with no writes.
- Verified versus unverified accounts, including the contract's unverified-signup case; the repair path.
- Each access failure: `PT401`, `PT403` (student, TA, other instructor, unenrolled admin), `PT404`, on read and on first and repeated writes.
- `anon` and `authenticated` cannot execute any of the three functions; `service_role` can.

## Python (PR #24 layout)

- **Repository:** reuse `repositories.exam_settings.ExamSettingsRepository.rpc` unchanged. `shortcut: a roster 503 says "Exam settings service unavailable"; rename when Anil generalizes the repository.`
- **`schemas/student_list.py`:**
  - `RosterStudent`: `email: str`, optional `full_name` and `sis_user_id` (accepted, ignored), `extra="forbid"`. No length cap in Python, so long emails reach SQL and return `invalid_email`.
  - `StudentListUpload`: `exam_id` (BIGINT string pattern), `students` 1–1000.
  - `StudentListUpdate`: `exam_id`, `expected_revision: str`, `add: list[RosterStudent] = []`, `remove: list[str] = []`; validator: 1–1000 entries in total.
  - Response models: `Roster` (`exam_id`, `revision`, `roster` of `{email, full_name: str | None, status: "active" | "invited"}`), `UploadResult` (+ `added`, `invited`, `skipped`, `rejected: [{index, code}]`), `UpdateResult` (+ `removed`).
- **`services/student_list.py`:** one method per route calling `viva_roster_read` or `viva_roster_write`, replies validated with `checked()` from `services.exam_settings`. An `errors` reply (PUT only) raises `RosterError(422, "Some roster entries are invalid", "invalid_rows", errors=...)`. Repository 404 and 409 are re-raised as `RosterError` with `exam_not_found` and `roster_changed` (message from the contract). POST drops `removed`.
- **`RosterError(HTTPException)`** carries `code` and extra fields. `app.py` registers one handler rendering `{"detail", "code", ...extra}` and includes the router. CORS already allows GET, POST, PUT.
- **`controllers/student_list.py`:** the three routes, `postgres_id` guard reused from `controllers.exam_settings`, `Cache-Control: no-store` on success.
- **Tests:** `backend/tests/test_student_list.py`, repository mocked as in `test_exam_settings.py`: RPC names and arguments, each status and `code`, body shapes, the 1–1000 bounds, no-store header, 401 `WWW-Authenticate`.
- **CI and acceptance:** `database-tests.yml` path filters add `backend/src/**/student_list.py`. `backend/acceptance/task-7.3.sh` and `task-7.4.sh` follow the README rule. `expect()` in `scripts/pre-pr-check.sh` sends no headers or body, so they check only the unauthenticated 401s against the deployed Worker; authenticated behavior is covered by pytest and the SQL tests.

## Rollout

- Branch `feat/roster-api` from PR #24's head; draft PR to `main` marked as stacked on #24 and #26, rebased after they merge.
- Merging deploys the Worker (`backend-deploy.yml`) but no workflow applies SQL. The hosted SQL must be applied first by a manual migration that Rahil and Anil authorize; until then the routes return 503. Hosted grants on `auth.users` are checked at that point.
- No `deploy.sh` run or hosted database change without Rahil's explicit authorization.

## Decisions

- Decision (2026-10-19, VIVA team): POST saves valid entries and returns `200` with `rejected`, also when every entry is rejected; PUT stays all-or-nothing. See the contract's Decisions.

## Open decisions

Carried from the contract; the code implements the interim behavior:

- Open decision: does an add re-add removed students and re-invite cancelled emails? — re-add, or require explicit restore — interim re-add.
- Open decision: store uploaded `full_name` and `sis_user_id`? — ignore, or add columns — interim ignore.
- Open decision: limits — keep or change — interim 1000 entries per request.

## Dependencies

- Dependency: approval of `GET /StudentList` and the `SECURITY DEFINER` helper in `viva_schema.sql` — Anil Kommineni.
- Dependency: PR #24 and PR #26 merged — Anil Kommineni, reviewers. Met 2026-10-19.
- Dependency: the 7.5 adapter must accept `200` with `rejected` from POST — Cheng-Shun Chuang.
- Dependency: hosted SQL rollout and hosted `auth.users` grant check — Rahil Desai and Anil Kommineni.
- Dependency: `claim_roster_invites` inserts from a pending invite without locking it, so a `PUT remove` that cancels the invite while the student verifies at the same moment can leave the student `active` (found in the 2026-10-19 final review; not exercisable in PGlite). Claiming with `UPDATE ... WHERE status = 'pending' RETURNING` before the insert would order it against the cancel — Anil Kommineni (schema owner).

## Rulings

- Revision is an md5 of sorted `email:status` entries; no new column.
- All row checks run in SQL so one response lists every invalid entry.
- Partial mode keys off `p_expected_revision IS NULL` (only POST passes NULL), so the function signature and grants stay unchanged.
- `ineligible_student` applies to any account with the email, verified or not (narrower).
- `ExamSettingsRepository` is reused instead of copied.
