# Roster API (tasks 7.3, 7.4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement `GET /StudentList`, `POST /UploadStudentList` and `PUT /UpdateStudentList` exactly as `docs/api/student-list-contract.md` (PR #26) defines them.

**Architecture:** Two service-role-only SQL functions (`viva_roster_read`, `viva_roster_write`) plus a `SECURITY DEFINER` verified-email helper, appended to section 12 of `database/viva_schema.sql`. They do all access checks, row checks and writes in one transaction. A thin FastAPI slice in PR #24's layout (schemas, services, controllers) calls them through the existing `ExamSettingsRepository.rpc`.

**Tech Stack:** PostgreSQL (PL/pgSQL), PGlite 0.5.9 + `node:test`, Python FastAPI on Cloudflare Workers, pydantic v2, pytest via `uv run pytest`.

**Spec:** `docs/superpowers/specs/2026-10-19-roster-api-design.md`. The contract (`docs/api/student-list-contract.md`) lives on branch `docs/sprint2-api-contracts` (PR #26); read it with `git show docs/sprint2-api-contracts:docs/api/student-list-contract.md`.

## Global Constraints

- Branch `feat/roster-api` (based on PR #24 head `e30d9d5`). Commits list only the author; no `Co-Authored-By` trailers.
- Synthetic data only (`synthetic-*@vt.edu`, fixed UUIDs). No real student data.
- Do not edit teammates' exam-settings files (`*/exam_settings.py`, `database/tests/exam_settings.integration.test.mjs`). Allowed shared edits: append to `viva_schema.sql` section 12 before its final `NOTIFY pgrst` line, `backend/src/app.py` (router + one handler), `database/package.json` test script, `.github/workflows/database-tests.yml` path filters, `backend/README.md`.
- SQL functions: `SET search_path = ''`, `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE ... TO service_role`; re-running section 12 must stay safe (`CREATE OR REPLACE`).
- Error strings, exact: 404 `{"detail": "Exam not found", "code": "exam_not_found"}`; 409 `{"detail": "Roster changed; reload before saving your changes", "code": "roster_changed"}`; 422 `{"detail": "Some roster entries are invalid", "code": "invalid_rows", "errors": [{"index": n, "code": "..."}]}`.
- Row codes: `invalid_email`, `duplicate_email`, `conflicting_entry`, `ineligible_student`. One code per entry, in that precedence.
- No `deploy.sh`, no hosted database changes, no push or PR without Rahil's explicit go-ahead.

## Review Focus

- A verified account whose stored `users.email` has mixed case is matched by a lowercase upload and listed in lowercase (test in Task 2).
- A deactivated but verified student is `added`, not invited or rejected (test in Task 2).
- An empty or whitespace-only email string returns `invalid_email`, not a 500 (test in Task 2).
- Removing an email whose assignment is already `removed` is `skipped` and does not change the revision (test in Task 3).
- PGlite has one connection, so the `FOR UPDATE` serialization of concurrent writes is not exercised; Task 1's definition test asserts the lock clause exists instead.

---

### Task 1: Verified-email helper and roster read (SQL)

**Files:**
- Modify: `database/viva_schema.sql` (append inside section 12, before `NOTIFY pgrst, 'reload schema';`)
- Modify: `database/package.json` (`"test"` runs `tests/*.test.mjs`)
- Create: `database/tests/roster.integration.test.mjs`

**Interfaces:**
- Produces: `public.viva_verified_accounts(p_emails text[]) RETURNS TABLE (email text, user_id uuid)`; `public.viva_roster_read(p_exam_id bigint, p_actor_id uuid) RETURNS jsonb` → `{exam_id: text, revision: text, roster: [{email, full_name, status}]}`.
- Test helpers later tasks reuse: `actor`, `exam`, `jsonRpc(sql, values)`, `read(examId, caller)`, `rosterCounts()`.

- [ ] **Step 1: Write the test file setup and failing tests**

Setup copies the `before()` pattern of `exam_settings.integration.test.mjs` (roles, `auth` schema stub with `email_confirmed_at`, load schema, re-run section 12, grants, `BEGIN; SET LOCAL ROLE service_role` / `ROLLBACK` per test). Fixtures:
- `actor` (UUIDs via `uid(n)`, email `synthetic-<name>@vt.edu` unless noted): `instructor` (course role instructor), `ta` (ta), `student` (student, active assignment on `exam.roster`), `removed` (student, `removed` assignment), `inactive` (instructor enrollment, `is_active = false`), `foreignInstructor` (instructor of `course.foreign`), `adminOutside` (account role admin, no enrollment), `verifiedNew` (no enrollment), `mixedCase` (auth email `Synthetic-MixedCase@VT.edu`), `deactivated` (verified student account, `is_active = false`, no enrollment), `unverified` (`email_confirmed_at` NULL), `missing` (no row).
- Every actor except `unverified` gets `email_confirmed_at = '2026-10-01T00:00:00Z'`.
- `exam.roster` in `course.own`, `exam.foreign` in `course.foreign`, `exam.missing` absent. A pending invite for `synthetic-pending@vt.edu` on `exam.roster`.

Tests:
```js
it('lists active assignments and pending invites sorted by email', async () => {
  const r = await read()
  assert.deepEqual(Object.keys(r).sort(), ['exam_id', 'revision', 'roster'])
  assert.equal(r.exam_id, exam.roster)
  assert.deepEqual(r.roster, [
    { email: 'synthetic-pending@vt.edu', full_name: null, status: 'invited' },
    { email: 'synthetic-student@vt.edu', full_name: 'Fixture student', status: 'active' },
  ])
})
it('returns a stable 32-hex revision', async () => {
  const [a, b] = [await read(), await read()]
  assert.match(a.revision, /^[0-9a-f]{32}$/); assert.equal(a.revision, b.revision)
})
it('rejects callers in Roles §3 order', async () => {
  for (const [caller, examId, code] of [
    [actor.inactive, exam.roster, 'PT401'], [actor.missing, exam.roster, 'PT401'],
    [actor.instructor, exam.missing, 'PT404'],
    [actor.student, exam.roster, 'PT403'], [actor.ta, exam.roster, 'PT403'],
    [actor.foreignInstructor, exam.roster, 'PT403'], [actor.adminOutside, exam.roster, 'PT403'],
  ]) await assert.rejects(read(examId, caller), { code }, `${caller} ${code}`)
})
it('reports only confirmed accounts, case-insensitively', async () => {
  const { rows } = await db.query('SELECT * FROM public.viva_verified_accounts($1::text[])',
    [['synthetic-verifiednew@vt.edu', 'synthetic-mixedcase@vt.edu', 'synthetic-unverified@vt.edu']])
  assert.deepEqual(rows.map(r => r.email).sort(), ['synthetic-mixedcase@vt.edu', 'synthetic-verifiednew@vt.edu'])
})
it('scopes privileges: helper is DEFINER, RPCs INVOKER, service_role only', async () => { /* for each signature in ROSTER_FUNCTIONS: prosecdef as expected, proconfig includes search_path="", service_role EXECUTE true, anon and authenticated false (query copied from the exam-settings privilege test) */ })
it('locks the exam row in the write function', async () => { /* skip until Task 2 adds it: assert pg_get_functiondef of viva_roster_write matches /FOR\s+UPDATE/i */ })
```
`ROSTER_FUNCTIONS` starts as `{ 'public.viva_verified_accounts(text[])': true, 'public.viva_roster_read(bigint,uuid)': false }` (value = expected `prosecdef`); Task 2 adds the write signature and un-skips the lock test.

- [ ] **Step 2: Run and confirm failure**

Run: `cd database && npm ci && npm test`
Expected: the exam-settings tests pass; the new roster tests fail with `function public.viva_roster_read(...) does not exist` / `viva_verified_accounts`.

- [ ] **Step 3: Implement the two functions in section 12**

Follow the spec's `viva_verified_accounts` and `viva_roster_read` sections. The access check is copied from `viva_exam_settings_read` (including `FOR SHARE` on the exam row). Revision: `md5(COALESCE(string_agg(email || ':' || status, ',' ORDER BY email), ''))` over the same rows the roster lists. Lowercase `users.email` in the output. Add the REVOKE/GRANT lines for both. No `ALTER ... OWNER`: like `claim_roster_invites`, the helper is owned by whoever applies the schema (`postgres` on Supabase).

- [ ] **Step 4: Run and confirm pass**

Run: `cd database && npm test`
Expected: all tests pass, including the exam-settings file (section 12 re-run still safe).

- [ ] **Step 5: Commit**

```bash
git add database/viva_schema.sql database/package.json database/tests/roster.integration.test.mjs
git commit -m "feat(db): roster read and verified-account helper (task 7.3)"
```

### Task 2: Roster write, add path and row checks (SQL)

**Files:**
- Modify: `database/viva_schema.sql` (section 12)
- Modify: `database/tests/roster.integration.test.mjs`

**Interfaces:**
- Consumes: Task 1 functions and helpers.
- Produces: `public.viva_roster_write(p_exam_id bigint, p_actor_id uuid, p_add text[], p_remove text[], p_expected_revision text) RETURNS jsonb` → either `{errors: [{index, code}]}` or the read object plus `{added, invited, removed, skipped}` (all integers). In this task `p_remove` is used only by the row checks; the remove path and revision check come in Task 3.

- [ ] **Step 1: Write failing tests**

Helper: `write(add, remove = [], rev = null, caller = actor.instructor, examId = exam.roster)`. `snapshot()` returns all `exam_assignments` and `roster_invites` rows for `exam.roster` ordered, for no-write assertions.
```js
it('adds a verified account and enrolls it as a student', ...)        // verifiedNew → added:1; roster status active; enrollments row course_role 'student'
it('re-activates a removed assignment', ...)                          // removed → added:1, status active
it('skips an already active student', ...)                            // student → skipped:1, snapshot unchanged
it('invites an unverified signup instead of adding it', ...)          // unverified → invited:1, roster entry full_name null, status invited; no exam_assignments row
it('invites an email with no account; repeat skips', ...)             // synthetic-nobody@vt.edu → invited:1; again → skipped:1
it('re-invites after a cancelled invite', ...)                        // set pending invite cancelled, upload synthetic-pending@vt.edu → invited:1
it('repairs a missed invite for a verified account', ...)             // insert pending invite for verifiedNew's email; upload it → added:1; that invite status claimed, claimed_by verifiedNew
it('matches a mixed-case stored email', ...)                          // 'synthetic-mixedcase@vt.edu' → added:1, roster email lowercase
it('adds a deactivated verified account', ...)                        // deactivated → added:1
it('returns every invalid entry and writes nothing', async () => {
  const before = await snapshot()
  const r = await write([' SYNTHETIC-VERIFIEDNEW@VT.EDU ', 'synthetic-verifiednew@vt.edu', 'not-an-email', 'synthetic-unverified@vt.edu'])
  assert.deepEqual(r, { errors: [{ index: 1, code: 'duplicate_email' }, { index: 2, code: 'invalid_email' }] })
  assert.deepEqual(await snapshot(), before)
})
it('rejects bad emails', ...)       // '', '   ', 'a b@vt.edu', 'x@gmail.com', 'a'.repeat(249)+'@vt.edu' (256 chars) → each invalid_email
it('rejects course staff', ...)     // synthetic-ta@vt.edu, synthetic-instructor@vt.edu → ineligible_student at their indexes
it('applies one code per entry', ...) // 'bad' twice → index 0 invalid_email, index 1 invalid_email (not duplicate_email)
it('rejects unauthorized writers on first and repeated requests', ...) // same caller/code table as Task 1, adding ['synthetic-student@vt.edu'] each time, twice; snapshot unchanged
```
Add the write signature to `ROSTER_FUNCTIONS` (`false`) and un-skip the lock test.

- [ ] **Step 2: Run and confirm failure**

Run: `cd database && npm test`
Expected: new tests fail with `function public.viva_roster_write(...) does not exist`.

- [ ] **Step 3: Implement `viva_roster_write` (add path)**

Follow spec steps 1, 3, 4 and 6. Build the normalized entries once:
```sql
-- (idx, list, email) with idx zero-based over add then remove
SELECT ord - 1, 'add', lower(btrim(e)) FROM unnest(COALESCE(p_add, '{}')) WITH ORDINALITY AS t(e, ord)
UNION ALL
SELECT cardinality(COALESCE(p_add, '{}')) + ord - 1, 'remove', lower(btrim(e)) FROM unnest(COALESCE(p_remove, '{}')) WITH ORDINALITY AS t(e, ord)
```
Compute the first matching code per entry with one `CASE` in precedence order. `duplicate_email` means an earlier entry in the same list has the same email. `conflicting_entry` means the email appears in the other list. `ineligible_student` means an add email whose `public.users` (`lower(email)`) has an enrollment in the exam's course with `course_role IN ('ta', 'instructor')`. If any code: `RETURN jsonb_build_object('errors', jsonb_agg(... ORDER BY idx))`. Otherwise apply adds (verified via `viva_verified_accounts`), count with `GET DIAGNOSTICS` or CTE row counts, and finish with `viva_roster_read(...) || jsonb_build_object('added', ..., 'invited', ..., 'removed', 0, 'skipped', ...)`.

- [ ] **Step 4: Run and confirm pass**

Run: `cd database && npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add database/viva_schema.sql database/tests/roster.integration.test.mjs
git commit -m "feat(db): roster upload with all-or-nothing row checks (task 7.3)"
```

### Task 3: Roster write, remove path and revision check (SQL)

**Files:**
- Modify: `database/viva_schema.sql` (`viva_roster_write`)
- Modify: `database/tests/roster.integration.test.mjs`

**Interfaces:**
- Consumes: Task 2's `viva_roster_write`, `write()`, `snapshot()`.
- Produces: the full spec behavior of `viva_roster_write` (no signature change).

- [ ] **Step 1: Write failing tests**

```js
it('removes an active student without deleting the row', ...)   // remove ['synthetic-student@vt.edu'] → removed:1; not in roster; exam_assignments status 'removed'
it('cancels a pending invite', ...)                               // remove ['synthetic-pending@vt.edu'] → removed:1; invite status 'cancelled'
it('skips emails not on the roster, including already removed', async () => {
  const rev = (await read()).revision
  const r = await write([], ['synthetic-nobody@vt.edu', 'synthetic-removed@vt.edu'])
  assert.deepEqual([r.removed, r.skipped], [0, 2]); assert.equal(r.revision, rev)
})
it('flags an email in both lists on both entries', ...)          // add ['synthetic-verifiednew@vt.edu'], remove ['SYNTHETIC-VERIFIEDNEW@vt.edu'] → [{0,'conflicting_entry'},{1,'conflicting_entry'}]
it('checks remove entries for invalid and duplicate emails', ...) // remove ['bad', 'synthetic-student@vt.edu', 'synthetic-student@vt.edu'] → [{0,'invalid_email'},{2,'duplicate_email'}]
it('rejects a stale revision with no writes', async () => {
  const before = await snapshot()
  await assert.rejects(write(['synthetic-verifiednew@vt.edu'], [], 'stale'), { code: 'PT409' })
  assert.deepEqual(await snapshot(), before)
})
it('accepts the current revision and returns a new one', ...)    // rev from read(); add verifiedNew with rev → ok; new revision !== rev
it('keeps the revision when nothing changes', ...)               // write(['synthetic-student@vt.edu'], [], rev) → revision === rev
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd database && npm test`
Expected: the remove and revision tests fail (remove is a no-op, stale revision not rejected).

- [ ] **Step 3: Implement spec steps 2 and 5**

The revision check runs after the access check and before the row checks: compare `p_expected_revision` with `viva_roster_read(...)->>'revision'` when it is not NULL, and raise `PT409` with message `Roster changed; reload before saving`. The remove path updates `exam_assignments` (status `active` → `removed`, matched through `public.users` on `lower(email)`) and `roster_invites` (`pending` → `cancelled`). An email counts as `removed` if either update touched it, otherwise `skipped`.

- [ ] **Step 4: Run and confirm pass**

Run: `cd database && npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add database/viva_schema.sql database/tests/roster.integration.test.mjs
git commit -m "feat(db): roster removal and revision check (task 7.4)"
```

### Task 4: `GET /StudentList` and `POST /UploadStudentList` (Python)

**Files:**
- Create: `backend/src/schemas/student_list.py`, `backend/src/services/student_list.py`, `backend/src/controllers/student_list.py`, `backend/tests/test_student_list.py`
- Modify: `backend/src/app.py`

**Interfaces:**
- Consumes: `repositories.exam_settings.ExamSettingsRepository`, `exam_settings_repository`; `services.exam_settings.checked`; `controllers.exam_settings.postgres_id`; `core.auth.CurrentUser`, `current_user`; SQL from Tasks 1–2.
- Produces:
  - `schemas.student_list`: `RosterStudent`, `StudentListUpload`, `RosterEntry`, `Roster`, `UploadResult`.
  - `services.student_list`: `RosterError(HTTPException)` with `__init__(self, status_code: int, detail: str, code: str, **extra)`, `StudentListService` with `read(exam_id: str, user) -> Roster` and `upload(body: StudentListUpload, user) -> UploadResult`, `student_list_service` dependency.
  - `controllers.student_list.router`.

- [ ] **Step 1: Write failing tests**

Reuse the `client` fixture and `install_transport` approach from `test_exam_settings.py` (monkeypatch `repositories.exam_settings.AsyncClient`, override `exam_settings_repository`). Constants: `EXAM = "9007199254740993"`, `ROSTER = {"exam_id": EXAM, "revision": "0"*32, "roster": [{"email": "synthetic-a@vt.edu", "full_name": None, "status": "invited"}]}`, `COUNTS = {"added": 0, "invited": 1, "removed": 0, "skipped": 0}`.
```python
def test_get_reads_roster_with_verified_actor(client, monkeypatch):
    # rpc viva_roster_read, payload == {"p_exam_id": EXAM, "p_actor_id": ACTOR}
    # 200, body == ROSTER, headers["cache-control"] == "no-store"
def test_post_passes_raw_emails_and_drops_removed(client, monkeypatch):
    # body {"exam_id": EXAM, "students": [{"email": " A@VT.EDU ", "full_name": "x", "sis_user_id": "1"}]}
    # payload == {"p_exam_id": EXAM, "p_actor_id": ACTOR, "p_add": [" A@VT.EDU "], "p_remove": [], "p_expected_revision": None}
    # 200, body == ROSTER | {"added": 0, "invited": 1, "skipped": 0}, no-store
def test_post_invalid_rows(client, monkeypatch):
    # rpc returns {"errors": [{"index": 1, "code": "duplicate_email"}]}
    # 422, body == {"detail": "Some roster entries are invalid", "code": "invalid_rows", "errors": [...]}
@pytest.mark.parametrize("pt,status,body", [
    ("PT404", 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    ("PT403", 403, {"detail": "Insufficient exam permissions"}),
    ("PT401", 401, {"detail": "Account is inactive or unavailable"}),
])
def test_rpc_errors_map_to_contract(...)       # also 401 has WWW-Authenticate: Bearer
@pytest.mark.parametrize("students", [[], [{"email": "a@vt.edu"}] * 1001, [{"email": "a@vt.edu", "extra": 1}], [{"email": None}]])
def test_post_schema_rejects(...)              # 422, detail is a list, no rpc call
def test_bigint_guard(...)                     # GET and POST with exam_id "9223372036854775808" → 422, no rpc call
def test_unexpected_reply_is_503(...)          # rpc returns {"exam_id": EXAM} → 503
def test_routes_require_token():               # no dependency override, no Authorization: GET, POST (no body) → 401
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd backend && uv run pytest tests/test_student_list.py -q`
Expected: FAIL (`ModuleNotFoundError: services.student_list` or 404 routes).

- [ ] **Step 3: Implement**

- Schemas: `extra="forbid"` everywhere; `exam_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")`; `RosterStudent.full_name: str | None = None`, `sis_user_id: str | None = None`; `students: list[RosterStudent] = Field(min_length=1, max_length=1000)`; `RosterEntry.status: Literal["active", "invited"]`; counts `int = Field(ge=0)`.
- Service: wraps `repository.rpc`; re-raises `HTTPException` 404 as `RosterError(404, "Exam not found", "exam_not_found")` and 409 as `RosterError(409, "Roster changed; reload before saving your changes", "roster_changed")`; an `errors` key raises the 422 `RosterError` with `errors=`; otherwise `checked(data, Model)`. `shortcut:` comment on the reused repository per the spec.
- `app.py`: `include_router(student_list_router)` and one `@app.exception_handler(RosterError)` returning `JSONResponse({"detail": exc.detail, "code": exc.code, **exc.extra}, exc.status_code, headers=exc.headers)`.
- Controller: `GET /StudentList` (query `exam_id` with the BIGINT pattern) and `POST /UploadStudentList`, both `postgres_id(...)` guarded, `response.headers["Cache-Control"] = "no-store"`, `response_model` set.

- [ ] **Step 4: Run and confirm pass**

Run: `cd backend && uv run pytest -q`
Expected: all pass (including existing suites).

- [ ] **Step 5: Commit**

```bash
git add backend/src/app.py backend/src/schemas/student_list.py backend/src/services/student_list.py backend/src/controllers/student_list.py backend/tests/test_student_list.py
git commit -m "feat(api): GET /StudentList and POST /UploadStudentList (task 7.3)"
```

### Task 5: `PUT /UpdateStudentList` (Python)

**Files:**
- Modify: `backend/src/schemas/student_list.py`, `backend/src/services/student_list.py`, `backend/src/controllers/student_list.py`, `backend/tests/test_student_list.py`

**Interfaces:**
- Consumes: Task 4's names.
- Produces: `StudentListUpdate` (`exam_id`, `expected_revision: str = Field(min_length=1)`, `add: list[RosterStudent] = []`, `remove: list[str] = []`, model validator: `1 <= len(add) + len(remove) <= 1000`), `UpdateResult` (`Roster` + `added`, `invited`, `removed`, `skipped`), `StudentListService.update(body, user) -> UpdateResult`.

- [ ] **Step 1: Write failing tests**

```python
def test_put_maps_add_remove_and_revision(client, monkeypatch):
    # body {"exam_id": EXAM, "expected_revision": "r1", "add": [{"email": "a@vt.edu"}], "remove": ["b@vt.edu"]}
    # payload == {..., "p_add": ["a@vt.edu"], "p_remove": ["b@vt.edu"], "p_expected_revision": "r1"}
    # 200, body == ROSTER | COUNTS, no-store
def test_put_stale_revision(client, monkeypatch):
    # rpc 409 {"code": "PT409"} → 409 {"detail": "Roster changed; reload before saving your changes", "code": "roster_changed"}
@pytest.mark.parametrize("body", [
    {"add": [], "remove": []},
    {"add": [{"email": "a@vt.edu"}] * 600, "remove": ["b@vt.edu"] * 401},
    {"add": [], "remove": ["b@vt.edu"], "expected_revision": ""},
])
def test_put_schema_rejects(...)   # merged over a valid body; 422 list detail, no rpc call
```
Extend `test_routes_require_token` with `PUT /UpdateStudentList`.

- [ ] **Step 2: Run and confirm failure**

Run: `cd backend && uv run pytest tests/test_student_list.py -q`
Expected: the new tests FAIL (405/404 on PUT).

- [ ] **Step 3: Implement** the schema, `update` (same RPC as upload, passing `p_remove` and `p_expected_revision`), and the `PUT /UpdateStudentList` route with the same guard and header.

- [ ] **Step 4: Run and confirm pass**

Run: `cd backend && uv run pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add backend/src backend/tests/test_student_list.py
git commit -m "feat(api): PUT /UpdateStudentList (task 7.4)"
```

### Task 6: CI filter, acceptance scripts, docs, final verification

**Files:**
- Modify: `.github/workflows/database-tests.yml` (add `"backend/src/**/student_list.py"` to both `paths` lists)
- Create: `backend/acceptance/task-7.3.sh`, `backend/acceptance/task-7.4.sh`
- Modify: `backend/README.md` (one paragraph: the roster routes, their SQL in section 12, and that hosted SQL must be applied manually before release)

- [ ] **Step 1: Acceptance scripts** (header comment like `task-4.5.sh`: run after merge and hosted SQL rollout; authenticated cases are covered by pytest and `database/tests/roster.integration.test.mjs`):
```bash
expect GET "/StudentList?exam_id=1" 401 '' "GET /StudentList without a token is 401"
expect POST /UploadStudentList 401 '' "POST /UploadStudentList without a token is 401"
```
`task-7.4.sh`: `expect PUT /UpdateStudentList 401 '' "PUT /UpdateStudentList without a token is 401"`.

- [ ] **Step 2: Validate the workflow and scripts**

Run: `ruby -ryaml -e 'YAML.load_file(".github/workflows/database-tests.yml")' && bash -n backend/acceptance/task-7.3.sh backend/acceptance/task-7.4.sh`
Expected: no output, exit 0.

- [ ] **Step 3: Full verification**

Run: `(cd database && npm test) && (cd backend && uv run pytest -q)`
Expected: both pass; record the counts.

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/database-tests.yml backend/acceptance/task-7.3.sh backend/acceptance/task-7.4.sh backend/README.md
git commit -m "chore: roster acceptance, CI path filter and README (tasks 7.3, 7.4)"
```

- [ ] **Step 5: Hand off to Rahil (no outward action)**

Run `/checkpoint`. Propose (do not apply) `memory-bank/active-context.md` and `progress.md` updates. Ask Rahil before pushing `feat/roster-api` or opening the draft PR stacked on #24 and #26. The PR body must list the open decisions, the dependencies and the manual hosted SQL rollout.
