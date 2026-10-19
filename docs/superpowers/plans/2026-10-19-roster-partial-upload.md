# Roster Partial Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `POST /UploadStudentList` saves valid entries and returns `200` with the rest in `rejected`; `PUT /UpdateStudentList` stays all-or-nothing.

**Architecture:** `viva_roster_write` keeps its signature. A `NULL` `p_expected_revision` (POST) switches it to partial mode: rejected indexes are skipped in the write loops and returned as `rejected`. The backend adds `rejected` to `UploadResult` only.

**Tech Stack:** PostgreSQL/PL/pgSQL (PGlite tests, `node --test`), FastAPI + pydantic (pytest).

**Spec:** `docs/superpowers/specs/2026-10-19-roster-api-design.md` and `docs/api/student-list-contract.md` (Decision 2026-10-19).

## Global Constraints

- `rejected` items are `{index, code}`, ordered by index, same codes and index rules as today's `errors`; `[]` when none.
- POST returns `200` even when every entry is rejected; counts cover saved entries only.
- PUT (revision given) is unchanged: any row error returns `{"errors": [...]}` with no writes, `422 invalid_rows` in the API.
- No change to the function signature, grants or `REVOKE` placement.

## Review Focus

- Retrying the same partial upload: saved entries come back `skipped`, the same entries are `rejected`, nothing changes. Pinned in Task 1 (mixed-upload test).
- Every entry rejected: no writes and an unchanged revision. Pinned in Task 1 (bad-emails test).
- An email in both lists with a NULL revision (not reachable through the API): neither side is written. Pinned in Task 1.
- PUT with one invalid and one valid add: nothing is written. Pinned in Task 1.
- A SQL reply without `rejected` on POST must fail closed (503), not pass as success. Pinned in Task 2 (`rejected` is required).

---

### Task 1: SQL partial mode

**Files:**
- Modify: `database/viva_schema.sql` (`viva_roster_write`, row-check block and both write loops)
- Test: `database/tests/roster.integration.test.mjs`

**Interfaces:**
- Produces: `viva_roster_write(...)` with NULL revision returns the roster object, `added`, `invited`, `removed`, `skipped` and `rejected: [{index, code}]`; with a revision, unchanged.

- [ ] **Step 1: Update and add tests** (all in `roster upload` / `roster update`)
  - `adds a verified account...`: also `assert.deepEqual(r.rejected, [])`.
  - Replace `returns every invalid entry and writes nothing` with `saves valid entries and lists rejected ones`: same four emails; `r.rejected` = `[{index:1,code:'duplicate_email'},{index:2,code:'invalid_email'}]`; `counts(r)` = `{added:1, invited:1, removed:0, skipped:0}`; roster has `synthetic-verifiednew@vt.edu` `active` and `synthetic-unverified@vt.edu` `invited`. Repeat the same write: counts `{added:0, invited:0, removed:0, skipped:2}`, same `rejected`, snapshot unchanged.
  - `rejects bad emails and accepts 255 characters`: assert on `r.rejected` (five `invalid_email`), counts all 0, `snapshot()` and `(await read()).revision` unchanged.
  - `rejects course staff`: `r.rejected` = indexes 0 and 2 `ineligible_student`; `r.added` = 1.
  - `applies one code per entry`: `(await write(['bad','bad'])).rejected` = both `invalid_email`.
  - New `writes neither side of an email in both lists without a revision`: `write(['synthetic-verifiednew@vt.edu'], ['synthetic-student@vt.edu','SYNTHETIC-VERIFIEDNEW@vt.edu'])` → `rejected` indexes 0 and 2 `conflicting_entry`, `removed` 1, `added` 0.
  - `flags an email in both lists...` and `checks remove entries...`: pass `(await read()).revision` as `rev`; expectations unchanged.
  - New `keeps PUT all-or-nothing`: with the current revision, `write(['bad','synthetic-verifiednew@vt.edu'], [], rev)` → `{errors:[{index:0,code:'invalid_email'}]}`, snapshot unchanged.
- [ ] **Step 2: Run `cd database && npm test`** — Expected: the changed/new tests FAIL (`errors` returned instead of `rejected`).
- [ ] **Step 3: Implement in `viva_roster_write`**
  - After the row checks: `IF v_errors IS NOT NULL AND p_expected_revision IS NOT NULL THEN RETURN jsonb_build_object('errors', v_errors); END IF;` with a one-line comment that a NULL revision (POST) saves valid entries.
  - Iterate both loops `WITH ORDINALITY` and skip an entry whose zero-based index (remove entries offset by `cardinality(p_add)`) appears in `v_errors`.
  - Final `RETURN`: add `'rejected', COALESCE(v_errors, '[]'::jsonb)` only when `p_expected_revision IS NULL`.
- [ ] **Step 4: Run `cd database && npm test`** — Expected: all pass.
- [ ] **Step 5: Commit** `feat(db): roster upload saves valid rows, lists rejected (task 7.3)`

### Task 2: Backend `rejected` on POST

**Files:**
- Modify: `backend/src/schemas/student_list.py`, `backend/src/services/student_list.py` (docstring/comment only if wording mentions all-or-nothing)
- Test: `backend/tests/test_student_list.py`

**Interfaces:**
- Consumes: Task 1's POST reply shape.
- Produces: `RowError(index: int >= 0, code: Literal["invalid_email","duplicate_email","conflicting_entry","ineligible_student"])`, `extra="forbid"`; `UploadResult` gains required `rejected: list[RowError]`; `UpdateResult` keeps `added/invited/skipped/removed` and has no `rejected` (split the shared counts into a base class).

- [ ] **Step 1: Tests**
  - `test_post_passes_raw_emails_and_drops_removed`: RPC body `ROSTER | COUNTS | {"rejected": []}`; response adds `"rejected": []`.
  - Replace `test_post_invalid_rows` with `test_post_returns_rejected_rows`: RPC body `ROSTER | COUNTS | {"rejected": [{"index": 1, "code": "duplicate_email"}]}` → `200`, body equals that minus `removed`.
  - `test_post_without_rejected_is_503`: RPC body `ROSTER | COUNTS` → `503`.
  - `test_put_invalid_rows`: RPC body `{"errors": [{"index": 1, "code": "duplicate_email"}]}` on `PUT` → `422` with the old `invalid_rows` body.
- [ ] **Step 2: Run `cd backend && uv run pytest -q tests/test_student_list.py`** — Expected: new/changed tests FAIL.
- [ ] **Step 3: Implement** the schema change above; update the `RosterStudent` comment "one 422 lists" → "one response lists".
- [ ] **Step 4: Run `cd backend && uv run pytest -q`** — Expected: all pass.
- [ ] **Step 5: Commit** `feat(api): POST /UploadStudentList returns rejected rows (task 7.3)`
