# Database migrations and SQL tests

The initial application schema is [viva_schema.sql](viva_schema.sql). Task 6.7's [exam-settings migration](migrations/20261012_exam_settings.sql) adds five server-only RPCs for transactional settings/grader changes, instructor settings reads, eligible graders, and permission-filtered exam reads/lists. It adds no columns or browser RLS grants. Its API integration contract remains proposed in [exam-settings-contract.md](../docs/api/exam-settings-contract.md).

## Local SQL verification

Use Node.js **22.22.3 or newer**. This folder has its own package and lockfile; **PGlite 0.5.9 is a development dependency only**, separate from backend and frontend runtime packages.

```sh
cd database
npm ci --ignore-scripts
npm test
```

The tests run the original schema and migration in **PostgreSQL 18.6 through PGlite/WebAssembly**, using an in-memory database, synthetic Auth records, and local `anon`, `authenticated`, and `service_role` roles. They verify permissions, saved reloads, atomic rollback, revision conflicts, timestamps, grader eligibility, and student/TA visibility. No Supabase/cloud credentials, hosted data, or Docker service are used.

`npm test` uses Node's test runner with `--experimental-test-isolation=none --test-force-exit`. PGlite's WebAssembly lifecycle interfered with the default subprocess runner's report/shutdown; these flags retain the full test/suite report and terminate the in-memory engine after the tests. Both successful tests and an intentionally failing assertion were checked to produce the appropriate process exit code. `VIVA_PGLITE_MODULE` may optionally point to an absolute external PGlite module path; normally the locked development dependency is used.

The engine has one connection. These tests **do not establish concurrent lock timing, native hosted PostgreSQL compatibility, hosted migration permissions, or end-to-end Supabase/Worker integration**. The initial schema targets PostgreSQL 15; the local engine's different major version remains a verification limit. They do exercise real SQL transactions and role privileges rather than HTTP mocks.

## Migration rollout

The SQL file remains unapplied to hosted services until a maintainer approves its review and rollout. Review the function signatures, course/assignment authorization, expected revision, and execution grants. The RPCs use `SECURITY INVOKER`, an empty `search_path`, qualified tables, and `EXECUTE` restricted to `service_role`; the backend must supply the actor from verified Auth, never client-provided identity.

Apply the **exact reviewed migration file** through an authorized SQL editor or approved migration runner after the initial schema and Supabase roles exist. The file runs its definitions/grants in a transaction and requests a PostgREST schema reload. Confirm the installed signatures/grants and exercise a synthetic settings save/reload before claiming hosted acceptance.

`init_db.sh` currently reads/generated migrations under `supabase/migrations`; it **does not discover `database/migrations` automatically**. The Cloudflare backend deployment workflow uploads Worker code and checks health; it **does not run SQL migrations**. Coordinate this explicit database rollout before releasing the new API. Do not reset or seed hosted data to install these functions, and do not treat a green application CI check or `/health` response as proof that they are installed.
