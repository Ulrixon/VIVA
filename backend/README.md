# Backend

This folder holds the VIVA API: a FastAPI app running on Cloudflare Python Workers. It will own authorization checks, exam and submission workflows, upload finalization, and grading/audit validation.

Status on `feat/exam-settings-panel` (2026-10-12): health/auth foundations plus the proposed task-6.7 saved-exam settings API. It is not deployed or connected to the real Exam Builder. Review/apply the SQL RPC migration before deploying these routes; an absent secret or RPC fails closed. See the [settings contract and release gates](../docs/api/exam-settings-contract.md).

The proposed upload contract (`/UploadUrl`, recommended as `POST` pending team confirmation, and upload completion under the working name `POST /UploadMedia`) is in [docs/api/upload-contract.md](../docs/api/upload-contract.md).

## Layout

- `src/app.py` – the FastAPI app. It has no Workers imports, so tests can load it with plain Python.
- `src/auth.py` – FastAPI dependencies that check the Supabase access token and the account role.
- `src/exam_settings.py` – authenticated settings, eligible graders, and visibility-filtered exam routes.
- `src/exam_settings_repository.py` – server-only HTTP/PostgREST RPC calls; permission checks and atomic saves live in the reviewed SQL migration.
- `src/entry.py` – the Workers entry point that wraps the app as an ASGI handler.
- `wrangler.jsonc` – Worker configuration. It deploys to the existing `viva-dev-api` Worker.
- `tests/` – pytest tests.

## Prerequisites

- [uv](https://docs.astral.sh/uv/) and Python 3.13 (`uv python install 3.13`)
- Node.js 22 or newer (Wrangler runs through `npx`)
- `npx wrangler login` with access to the VIVA Cloudflare account (manual deploys only)

## Commands

Run these from `backend/`:

```sh
uv sync                    # install dependencies
uv run pytest              # run tests
uv run pywrangler dev      # local Worker on http://localhost:8787
scripts/deploy.sh          # manual deploy; see "Deployment"
```

`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are public values in `wrangler.jsonc` `vars`; the auth dependencies read them. `BUILD_VERSION` defaults to `dev`. `scripts/deploy.sh` sets it to the last commit that changed `backend/`, and refuses to deploy uncommitted backend changes. Commits that touch only docs or `memory-bank/` don't change the version, so they don't need a redeploy.

Task 6.7 additionally requires a backend-only `SUPABASE_SECRET_KEY` with service-role access. Set it interactively with `uv run pywrangler secret put SUPABASE_SECRET_KEY` for an authorized deployment, or use a local Git-ignored `.dev.vars` for local testing. Never use a Supabase Management PAT, the native connection-check login, or a frontend `VITE_*` variable for this. Worker Secrets are encrypted configuration bindings, not Terraform-managed credentials. Do not run the secret command merely to execute the unit tests; they use synthetic HTTP responses. No secret values belong in Git or the memory bank.

The migration is `database/migrations/20261012_exam_settings.sql`; review it with Anil and the database owner. Existing `exams` and `exam_graders` columns are reused. No migration is automatically applied by the current backend deployment workflow, so merging code alone does not activate working database routes. The proposed endpoint names, shared Builder transaction, and hosted acceptance remain pending.

## Deployment

Merging a change under `backend/` into `main` deploys it automatically. The [Backend deploy](../.github/workflows/backend-deploy.yml) workflow installs dependencies with `uv sync --locked`, runs pytest, runs `scripts/deploy.sh`, and then checks that `/health` reports the new version. Failing tests stop the deploy. The run's summary page shows the deployed version.

The workflow authenticates with the `CLOUDFLARE_WORKERS_API_TOKEN` repository secret, a Cloudflare Account API token limited to Workers Scripts: Edit. Pull requests never run it, so PR code cannot read the token. To redeploy `main` without a new merge, use **Run workflow** on the workflow's Actions page.

Run `scripts/deploy.sh` by hand only for the pre-PR check below or to recover from a failed automatic deploy.

## Before opening a PR

Every backend PR includes a pre-PR check report in its description.

1. Write the task's acceptance criteria as `acceptance/task-<id>.sh`, one `expect` line per criterion (see `acceptance/task-1.3.sh` and `expect()` in `scripts/pre-pr-check.sh`).
2. Commit, then deploy with `scripts/deploy.sh`.
3. Run the check and paste the printed Markdown into the PR's "Backend pre-PR check" section:

   ```sh
   export API="https://viva-dev-api.cchengshun.workers.dev"
   scripts/pre-pr-check.sh 1.3
   ```

The report covers:

- **A. Correctness:** pytest plus the task's acceptance criteria against the deployed Worker.
- **D. Operations:** the deployed version matches the latest backend commit; startup time; bundle size against the 64 MiB uncompressed limit; Workers Logs enabled; latency (first request versus warm requests).

Output is saved in `.pre-pr/` (Git-ignored). Any ❌ makes the script exit non-zero; ⚠️ items need a sentence in the PR explaining them.

To watch live requests, run `uv run pywrangler tail` and call the API from another terminal.
