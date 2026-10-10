# Backend

This folder holds the VIVA API: a FastAPI app running on Cloudflare Python Workers. It will own authorization checks, exam and submission workflows, upload finalization, and grading/audit validation.

Status: scaffold. The only route is `GET /health`, which returns `{"status": "ok", "version": "<build version>"}`. Unknown routes return FastAPI's JSON 404.

The proposed upload contract (`/UploadUrl`, recommended as `POST` pending team confirmation, and upload completion under the working name `POST /UploadMedia`) is in [docs/api/upload-contract.md](../docs/api/upload-contract.md).

## Layout

- `src/app.py` – the FastAPI app. It has no Workers imports, so tests can load it with plain Python.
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

`BUILD_VERSION` defaults to `dev`. `scripts/deploy.sh` sets it to the last commit that changed `backend/`, and refuses to deploy uncommitted backend changes. Commits that touch only docs or `memory-bank/` don't change the version, so they don't need a redeploy.

### AssemblyAI probe

`uv run python scripts/assemblyai_probe.py` lists its checks and sends nothing. With `ASSEMBLYAI_API_KEY` in `.dev.vars`, `(set -a; . ./.dev.vars; set +a; uv run python scripts/assemblyai_probe.py --live)` transcribes AssemblyAI's sample audio, deletes the transcripts, and prints a results table. See [docs/integrations/assemblyai.md](../docs/integrations/assemblyai.md).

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
