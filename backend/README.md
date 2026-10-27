# Backend

This folder holds the VIVA API: a FastAPI app running on Cloudflare Python Workers. It will own authorization checks, exam and submission workflows, upload finalization, and grading/audit validation.

Status on `feat/exam-settings-panel` (2026-10-13): main's merged task-6.3 upload implementation and this branch's proposed task-6.7 saved-exam settings API are both registered. `GET /health` remains public. The attachment route validates instructor access and a bounded PDF, stores it through private R2, and saves its key against an existing exam. Settings use atomic SQL RPCs and visibility/grader checks. Both real Builder integrations and full hosted acceptance remain pending; settings RPCs are not installed by this merge resolution. See the [upload handoff](../docs/api/exam-document-upload.md) and [settings contract/release gates](../docs/api/exam-settings-contract.md).

The proposed upload contract (`/UploadUrl`, recommended as `POST` pending team confirmation, and upload completion under the working name `POST /UploadMedia`) is in [docs/api/upload-contract.md](../docs/api/upload-contract.md).

## Layout

Requests flow controller → service → repository/storage. Each layer has one file per feature (`exam_documents.py`, `exam_settings.py`), and each module exposes a FastAPI dependency provider so tests can override it.

- `src/app.py` – the FastAPI app: CORS and router registration. It has no Workers imports, so tests can load it with plain Python.
- `src/entry.py` – the Workers entry point that wraps the app as an ASGI handler.
- `src/core/auth.py` – FastAPI dependencies that check the Supabase access token and the account role.
- `src/controllers/` – HTTP routes and request parsing.
  - `health.py` – public `GET /health`.
  - `exam_settings.py` – authenticated settings, eligible graders, and visibility-filtered exam routes; BIGINT path/query ID checks.
  - `exam_documents.py` – authenticated instructor PDF route, filename header parsing, and bounded PDF validation.
  - `student_exams.py` – `GET /Exams` for student accounts; `Cache-Control: no-store`.
  - `exams.py` – `POST /UploadAssignment`, `PUT /UpdateAssignment` and `GET /exams/{exam_id}/content` for instructor accounts; reads the JSON body (256 KiB limit) only after the role check.
- `src/services/` – workflow and response validation between controllers and data access.
  - `exam_settings.py` – maps each operation to its SQL RPC and validates the reply.
  - `exam_documents.py` – authorize, store in R2, record the attachment, and clean up on failure.
  - `student_exams.py` – validates the student exam list and refuses a reply for another account.
  - `exams.py` – sends the validated exam or changes to `viva_exam_create` / `viva_exam_update` and checks the reply.
- `src/repositories/` – server-only PostgREST access.
  - `exam_settings.py` – RPC calls; permission checks and atomic saves live in the reviewed SQL migration.
  - `exam_documents.py` – active-profile/course-instructor checks and attachment metadata writes.
  - `student_exams.py` – calls `viva_student_exams_list` (schema section 13), which does the visibility filtering.
  - `exams.py` – calls `viva_exam_create` (schema section 14), `viva_exam_update` (section 15) and `viva_exam_read_content` (section 16).
- `src/schemas/` – Pydantic request and response models (`exam_settings.py`, `student_exams.py`, `exams.py`).
- `src/core/errors.py` – `CodedHTTPException`, for errors whose body carries a contract `code` beside `detail`.
- `src/storage/exam_documents.py` – private R2 binding `put`/`delete` helper with binary-safe Workers conversion.
- `src/llm/` – async client for the VT ARC LLM API (see "ARC LLM client"). No route uses it yet.
- `wrangler.jsonc` – Worker configuration. It deploys to the existing `viva-dev-api` Worker.
- `scripts/arc_probe.py` – manual ARC access check for task 5.3.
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

## ARC LLM client

`src/llm/arc_client.py` calls the OpenAI-compatible [VT ARC LLM API](https://www.docs.arc.vt.edu/ai/011_llm_api_arc_vt_edu.html) (`/chat/completions` and `/embeddings`) with async `httpx`. It retries 429 (waiting ARC's `error.retry_after_s`), 5xx, and connection failures, and does not retry timeouts or other 4xx errors. Errors and logs include only the HTTP status and ARC's short error code or reason, never the key, prompts, or ARC's error text. Findings for task 5.3 are in [docs/integrations/arc-llm.md](../docs/integrations/arc-llm.md).

Settings are read from the Worker `env` or, for scripts, the process environment:

| Variable | Default |
| --- | --- |
| `ARC_API_KEY` | none; required |
| `ARC_API_BASE_URL` | `https://llm-api.arc.vt.edu/api/v1` (must be `https`) |
| `ARC_MODEL` | `gpt-oss-120b` |
| `ARC_EMBEDDING_MODEL` | `Qwen3-Embedding-4B` |
| `ARC_TIMEOUT_SECONDS` | `120` |

ARC keys are personal, and ARC prohibits sharing them without approval. For local use, copy `.dev.vars.example` to `.dev.vars` (Git-ignored) and set your own key in an editor. Tests use mocks and need no key. The deploy workflow copies the approved `ARC_API_KEY` and the team `ASSEMBLYAI_API_KEY` GitHub Actions secrets to the deployed Worker; see the findings pages.

In testing on 2026-10-07, requests from outside the VT network returned HTTP 403 and succeeded once connected to the VT VPN. ARC does not document this restriction; see the findings page.

```sh
uv run python scripts/arc_probe.py   # dry run: lists checks, sends nothing
# Live: loads your key in a subshell (not printed, not kept in your shell) and
# sends a few tiny synthetic prompts.
(set -a; . ./.dev.vars; set +a; uv run python scripts/arc_probe.py --live)
```

Both features use backend-only `SUPABASE_SECRET_KEY` with service-role access (the upload adapter also accepts legacy `SUPABASE_SERVICE_ROLE_KEY`). Set a Worker Secret interactively for an authorized release, or use Git-ignored `.dev.vars` locally. Never use the root `.env` Management PAT, connection-probe login, or a frontend `VITE_*` variable for this. Worker Secrets are encrypted configuration bindings, not Terraform-managed credentials. Unit tests use synthetic HTTP responses and need no real credentials. No secret values belong in Git or the memory bank.

The SQL functions are section 12 of `database/viva_schema.sql`; review them with Anil and the database owner. Existing `exams` and `exam_graders` columns are reused. No migration is automatically applied by the current backend deployment workflow, so merging code alone does not activate working database routes. The proposed endpoint names, shared Builder transaction, and hosted acceptance remain pending.
The roster routes (`GET /StudentList`, `POST /UploadStudentList`, `PUT /UpdateStudentList`; tasks 7.3 and 7.4, contract in `docs/api/student-list-contract.md`) call `viva_roster_read` and `viva_roster_write`, also in section 12, through the same service-role RPC client. Like the settings functions, they must be applied to the hosted database by hand before release; until then these routes return 503.
`EXAM_DOCUMENTS_BUCKET` binds the existing private `viva-dev-reports` bucket; local `pywrangler dev` uses local emulated R2, not the hosted bucket. The [upload handoff](../docs/api/exam-document-upload.md) explains permission checks, partial-write recovery, limits, and required live acceptance.

On 2026-10-12, the user-authorized setup installed `SUPABASE_SECRET_KEY` on `viva-dev-api` using a dedicated Supabase key named `viva_dev_api`. A zero-row Data API read and secret-name read-back succeeded; the existing health/build version remained unchanged at that time. No key value is stored here or in Git. Task 6.3 subsequently reached main through PR #19; this conflict-resolution work does not independently deploy/upload or verify its hosted acceptance.

One CORS middleware serves both routers: GET/PUT/POST, Authorization/Content-Type/X-Filename, production Pages/local origins and `pr-N.viva-dev.pages.dev`, without cookie credentials. Keep this union when adding routes; two separately restrictive CORS layers can reject an otherwise valid upload or settings preflight.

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
