# Database schema and SQL tests

The whole application schema is one file, [viva_schema.sql](viva_schema.sql); its header keeps a dated change history. Section 12 (task 6.7) adds five server-only RPCs for transactional settings/grader changes, instructor settings reads, eligible graders, and permission-filtered exam reads/lists. It adds no columns or browser RLS grants. Its API integration contract remains proposed in [exam-settings-contract.md](../docs/api/exam-settings-contract.md). Section 13 (task 8.2) adds `viva_student_exams_list`, the server-only query behind `GET /Exams`: the caller's published, actively rostered exams across their courses, each with their active submission. Its rules are documented in the section 13 header.

## Local SQL verification

Use Node.js **22.22.3 or newer**. This folder has its own package and lockfile; **PGlite 0.5.9 is a development dependency only**, separate from backend and frontend runtime packages.

```sh
cd database
npm ci --ignore-scripts
npm test
```

The tests run the schema, then rerun section 12 on its own, in **PostgreSQL 18.6 through PGlite/WebAssembly**, using an in-memory database, synthetic Auth records, and local `anon`, `authenticated`, and `service_role` roles. They verify permissions, saved reloads, atomic rollback, revision conflicts, timestamps, grader eligibility, and student/TA visibility. No Supabase/cloud credentials, hosted data, or Docker service are used.

`npm test` uses Node's test runner with `--experimental-test-isolation=none --test-force-exit`. PGlite's WebAssembly lifecycle interfered with the default subprocess runner's report/shutdown; these flags retain the full test/suite report and terminate the in-memory engine after the tests. Both successful tests and an intentionally failing assertion were checked to produce the appropriate process exit code. `VIVA_PGLITE_MODULE` may optionally point to an absolute external PGlite module path; normally the locked development dependency is used.

The engine has one connection. These tests **do not establish concurrent lock timing, native hosted PostgreSQL compatibility, hosted migration permissions, or end-to-end Supabase/Worker integration**. The initial schema targets PostgreSQL 15; the local engine's different major version remains a verification limit. They do exercise real SQL transactions and role privileges rather than HTTP mocks.

## Rollout of section 12

Section 12 remains unapplied to hosted services until a maintainer approves its review and rollout. Review the function signatures, course/assignment authorization, expected revision, and execution grants. The RPCs use `SECURITY INVOKER`, an empty `search_path`, qualified tables, and `EXECUTE` restricted to `service_role`; the backend must supply the actor from verified Auth, never client-provided identity.

A new database gets every section with the rest of `viva_schema.sql`. A database built from an earlier version of the file needs the sections added since then applied on their own (section 12 from 2026-10-12, section 13 from 2026-10-19), run through an authorized SQL editor; their statements are `CREATE OR REPLACE`/`REVOKE`/`GRANT` and end with a PostgREST schema reload, so rerunning them is safe. Don't rerun the whole file on a database with data. Confirm the installed signatures/grants and exercise a synthetic settings save/reload before claiming hosted acceptance.

`init_db.sh` builds local databases from `supabase/migrations/20260928000000_initial_schema.sql`, a copy of `viva_schema.sql`. On a hosted project where that version is already recorded as applied, `supabase db push` **will not** apply section 12. The Cloudflare backend deployment workflow uploads Worker code and checks health; it **does not run SQL migrations**. Coordinate this explicit database rollout before releasing the new API. Do not reset or seed hosted data to install these functions, and do not treat a green application CI check or `/health` response as proof that they are installed.
