# Hosted Roster SQL Rollout Plan

> Operations runbook, not code: each task is a gate with a query and its expected result instead of a TDD cycle. Nothing here runs until Rahil authorizes the specific gate.

**Goal:** Install the roster functions (`viva_verified_accounts`, `viva_roster_read`, `viva_roster_write`) on the hosted Supabase project `mrfgptvywxcdxqyczxwh`, and prove that `viva_verified_accounts` can read `auth.users` there.

**Why now:** PR #27 merged on 2026-10-21 (merge `03e33b2`). The Backend deploy run `39648924957` succeeded, so `viva-dev-api` now serves `GET /StudentList`, `POST /UploadStudentList` and `PUT /UpdateStudentList`. The workflow uploads Worker code only and runs no SQL (`database/README.md`), so these routes fail at the RPC call until the functions exist.

**Source:** `database/viva_schema.sql` at `03e33b2`, from the line `-- Exam roster (tasks 7.3, 7.4; docs/api/student-list-contract.md).` through `NOTIFY pgrst, 'reload schema';` (lines 1192–1430). Contract: `docs/api/student-list-contract.md`.

## Constraints

- Apply the roster block only. Section 12 also holds the exam-settings functions (lines 844–1190); their hosted rollout belongs to that task's owner and is out of scope.
- Do not rerun the whole schema file, reset or seed the hosted database (`database/README.md`).
- Run as `postgres` (the Supabase dashboard SQL editor's role) so `viva_verified_accounts` is owned by `postgres`, the owner that worked in the 2026-10-18 local check.
- Synthetic accounts only; no real student emails.
- This machine has no root `.env`, so no Management API token. Gates run in the dashboard SQL editor by someone with project access.

## Open decisions and dependencies

- Open decision: who may apply SQL to the hosted project? `database/README.md` says section 12 waits for "a maintainer" to approve review and rollout, without naming one. Options: Anil (schema owner) applies; Rahil applies with Anil's written approval. Interim: nothing is applied.
- Dependency: approval of the `SECURITY DEFINER` helper and `GET /StudentList` — Anil Kommineni. He approved PR #27, which contains both. Whether that approval covers the hosted rollout is unconfirmed.
- Dependency: project access to the hosted SQL editor — whoever is chosen above.

## Review Focus

1. Hosted tables differ from the local schema (columns used by the functions missing): `CREATE FUNCTION` for plpgsql still succeeds, and calls then fail at runtime. Gate 1b catches it.
2. `postgres` cannot read `auth.users` on hosted: the helper installs and fails on its first call. Gate 1c and Gate 4 catch it.
3. Supabase default privileges grant `EXECUTE` on new functions to `authenticated`: any user could probe which emails are verified. Gate 3 checks the REVOKE held.
4. PostgREST keeps its old schema cache: the backend gets "function not found" after the install. Gate 4's API call catches it.
5. An earlier, different version of a roster function already exists on hosted: `CREATE OR REPLACE` keeps its old owner and grants. Gate 1a records it before anything changes.

---

> **Result 2026-10-21 (read-only queries in the hosted SQL editor):** the three roster functions already exist on hosted, owned by `postgres`, `search_path=""`, `SECURITY DEFINER` only on `viva_verified_accounts`, `EXECUTE` only for `postgres` and `service_role`. `md5(prosrc)` prefixes match `03e33b2` (`viva_roster_read` `173df69b884f`, `viva_roster_write` `6df001edb4f1`, `viva_verified_accounts` `cb48d564d891`). Table columns and `trg_enroll_rostered_student` match; `postgres` can read `auth.users`. Gate 2 is not needed. Who applied the functions, and when, is unrecorded. Gate 4a passed: as `service_role`, `viva_verified_accounts(ARRAY['viva.instructor@vt.edu'])` returned that account's row, so the helper reads `auth.users` on hosted. Gate 4b passed against `viva-dev-api.cchengshun.workers.dev`, exam `1` (CS 4520, unpublished sample): instructor 200 `{"exam_id":"1","revision":"d41d8cd98f00b204e9800998ecf8427e","roster":[]}`; `viva.student1` 403 "Insufficient exam permissions"; no token 401 "Invalid or missing token". Gate 4c (hosted writes) not run.

### Gate 1: Read-only pre-check (needs authorization: read-only queries on hosted)

Run in the SQL editor. Save the results; they decide rollback.

- [ ] **1a. Existing functions**

```sql
SELECT p.oid::regprocedure AS signature, pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer, p.proconfig, p.proacl
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('viva_verified_accounts', 'viva_roster_read', 'viva_roster_write',
                    'claim_roster_invites', 'handle_new_user');
```

Expected: `claim_roster_invites` and `handle_new_user` exist; the three roster functions do not. If any roster function already exists, stop and compare it with the source before going on.

- [ ] **1b. Tables and columns the functions use**

```sql
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('users', 'exams', 'enrollments', 'exam_assignments', 'roster_invites')
ORDER BY table_name, ordinal_position;
SELECT tgname FROM pg_trigger WHERE tgname = 'trg_enroll_rostered_student';
```

Expected: matches sections 1–3 of `viva_schema.sql` at `03e33b2` (including `enrollments.course_role` and `roster_invites.status`), and the trigger exists. Any difference: stop and report to Anil.

- [ ] **1c. auth.users and service_role privileges**

```sql
SELECT current_user,
       has_schema_privilege('postgres', 'auth', 'USAGE')            AS pg_auth_usage,
       has_table_privilege('postgres', 'auth.users', 'SELECT')      AS pg_auth_users_select,
       has_table_privilege('service_role', 'auth.users', 'SELECT')  AS sr_auth_users_select,
       has_table_privilege('service_role', 'public.exam_assignments', 'SELECT,INSERT,UPDATE') AS sr_assign,
       has_table_privilege('service_role', 'public.roster_invites',   'SELECT,INSERT,UPDATE') AS sr_invites,
       has_table_privilege('service_role', 'public.enrollments',      'SELECT')               AS sr_enroll,
       has_table_privilege('service_role', 'public.exams',            'SELECT')               AS sr_exams,
       has_table_privilege('service_role', 'public.users',            'SELECT')               AS sr_users;
```

Expected: `current_user = postgres`; `pg_auth_usage` and `pg_auth_users_select` true; every `sr_*` true. `sr_auth_users_select` is expected false (that is why the helper is `SECURITY DEFINER`). If `pg_auth_users_select` is false, stop: the helper would fail on hosted, and the fix is a schema decision for Anil.

### Gate 2: Apply the roster block (needs authorization: hosted schema change)

- [ ] **2a. Extract the exact block from merged main**

```bash
git show 03e33b2:database/viva_schema.sql \
  | sed -n '/^-- Exam roster (tasks 7.3, 7.4/,/^NOTIFY pgrst/p' > "$TMPDIR/roster-block.sql"
head -1 "$TMPDIR/roster-block.sql"; tail -1 "$TMPDIR/roster-block.sql"; wc -l < "$TMPDIR/roster-block.sql"
```

Expected: first line `-- Exam roster (tasks 7.3, 7.4; docs/api/student-list-contract.md).`, last line `NOTIFY pgrst, 'reload schema';`, 238 lines.

- [ ] **2b. Run it in one transaction**

Paste the block between `BEGIN;` and `COMMIT;` in the SQL editor. Expected: no error. `NOTIFY` is delivered on commit.

### Gate 3: Read back (read-only)

- [ ] **3a.** Rerun the 1a query. Expected for the three roster functions: owner `postgres`; `security_definer` true only for `viva_verified_accounts(text[])`; `proconfig` = `{search_path=""}`; `proacl` lists only `postgres` and `service_role` with `X`.

- [ ] **3b. Negative grants**

```sql
SELECT r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') AS can_execute
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS r(role),
     (VALUES ('public.viva_verified_accounts(text[])'),
             ('public.viva_roster_read(bigint, uuid)'),
             ('public.viva_roster_write(bigint, uuid, text[], text[], text)')) AS f(fn);
```

Expected: true only for `service_role`.

### Gate 4: auth.users grant check and API smoke test

- [ ] **4a. Helper as service_role (read-only)**

```sql
BEGIN;
SET LOCAL ROLE service_role;
SELECT * FROM public.viva_verified_accounts(ARRAY['<seeded synthetic instructor email, lowercase>']);
ROLLBACK;
```

Expected: one row with that email and its user id; no `permission denied for table users`. Use an account from `database/seed_dev_data.py`.

- [ ] **4b. Hosted API, read and negative paths** (needs authorization: requests to the shared dev Worker as seeded synthetic accounts)

`database/seed_dev_data.py` seeds `viva.instructor@vt.edu` and course `CS 4520` but no exam. First check for an existing synthetic exam in that course (`SELECT id, title FROM public.exams WHERE course_id = <CS 4520 id>;`); creating one is a hosted write and needs its own authorization.

`GET /StudentList?exam_id=<synthetic exam in CS 4520>`:
- seeded instructor of that course → 200 with the roster object from the contract;
- seeded student → 403;
- no token → 401.

- [ ] **4c. Hosted write** (separate authorization: writes hosted rows). `POST /UploadStudentList` on a synthetic exam with one seeded verified student and one unknown synthetic email → 200 with the unknown email listed per the contract. Then `PUT /UpdateStudentList` removing them with the returned revision → 200. This leaves inactive assignment and cancelled invite rows (they are not deleted by design).

### Rollback

If a gate after 2 fails and Gate 1a showed no roster functions:

```sql
BEGIN;
DROP FUNCTION public.viva_roster_write(bigint, uuid, text[], text[], text);
DROP FUNCTION public.viva_roster_read(bigint, uuid);
DROP FUNCTION public.viva_verified_accounts(text[]);
NOTIFY pgrst, 'reload schema';
COMMIT;
```

This restores the current state (routes deployed, RPCs missing). It removes no table data.

### After the rollout

- [ ] Propose memory-bank updates (`active-context.md`, `progress.md`) with the gate results, for Rahil's approval.
- [ ] Raise with Anil that `database/README.md` says section 12 is unapplied on hosted and that `init_db.sh` points at `supabase/migrations/20260928000000_initial_schema.sql`, which no longer exists. Both are his files.
