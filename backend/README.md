# Backend

This folder holds the VIVA API: a FastAPI app running on Cloudflare Python Workers. It will own authorization checks, exam and submission workflows, upload finalization, and grading/audit validation.

Task 11.5 adds read-only `GET /SubmissionWorkspace?submission_id=…` for authorized course instructors and assigned TAs. It returns saved rubric definitions and submission context. Existing `/Transcript` and `/SwapSpeakers` remain the transcript read/correction APIs; video/report links stay on `/IndividualSubmission`. It reuses existing section-18 authorization helpers and adds no SQL migration or grading writes. See the [response/access contract](../docs/api/submission-workspace-contract.md) and [frontend workspace guide](../docs/frontend/grading-workspace.md). Backend deployment and hosted verification of this new route remain pending.

Status on `feat/exam-settings-panel` (2026-10-13): main's merged task-6.3 upload implementation and this branch's proposed task-6.7 saved-exam settings API are both registered. `GET /health` remains public. The attachment route validates instructor access and a bounded PDF, stores it through private R2, and saves its key against an existing exam. Settings use atomic SQL RPCs and visibility/grader checks. Both real Builder integrations and full hosted acceptance remain pending; settings RPCs are not installed by this merge resolution. See the [upload handoff](../docs/api/exam-document-upload.md) and [settings contract/release gates](../docs/api/exam-settings-contract.md).

The proposed upload contract (`/UploadUrl`, recommended as `POST` pending team confirmation, and upload completion under the working name `POST /UploadMedia`) is in [docs/api/upload-contract.md](../docs/api/upload-contract.md).

Student cloud submission adds `GET /StudentExamSubmission` (leaving main’s `/StudentExam` contract unchanged), nonmutating `POST /VerifyUpload`, and atomic `POST /SubmitExam`. Apply the additive schema migration before backend/frontend rollout; legacy `/CompleteUpload` remains compatible. See the [API contract](../docs/api/student-cloud-submission.md) and [rollout guide](../docs/frontend/student-cloud-submission.md#rollout).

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

Both features use backend-only `SUPABASE_SECRET_KEY` with service-role access (the upload adapter also accepts legacy `SUPABASE_SERVICE_ROLE_KEY`). Set a Worker Secret interactively for an authorized release, or use Git-ignored `.dev.vars` locally. Never use the root `.env` Management PAT, connection-probe login, or a frontend `VITE_*` variable for this. Worker Secrets are encrypted configuration bindings, not Terraform-managed credentials. Unit tests use synthetic HTTP responses and need no real credentials. No secret values belong in Git or the memory bank.

The SQL functions are section 12 of `database/viva_schema.sql`; review them with Anil and the database owner. Existing `exams` and `exam_graders` columns are reused. No migration is automatically applied by the current backend deployment workflow, so merging code alone does not activate working database routes. The proposed endpoint names, shared Builder transaction, and hosted acceptance remain pending.
The roster routes (`GET /StudentList`, `POST /UploadStudentList`, `PUT /UpdateStudentList`; tasks 7.3 and 7.4, contract in `docs/api/student-list-contract.md`) call `viva_roster_read` and `viva_roster_write`, also in section 12, through the same service-role RPC client. Like the settings functions, they must be applied to the hosted database by hand before release; until then these routes return 503.
`EXAM_DOCUMENTS_BUCKET` binds the existing private `viva-dev-reports` bucket; local `pywrangler dev` uses local emulated R2, not the hosted bucket. The [upload handoff](../docs/api/exam-document-upload.md) explains permission checks, partial-write recovery, limits, and required live acceptance.

Submission view links (`GET /IndividualSubmission`, task 11.1) are presigned R2 `GET` URLs that last 15 minutes (`VIEW_LINK_SECONDS`, 60 to 3600). They need an R2 API token with **Object Read only**, limited to `viva-dev-recordings` and `viva-dev-reports`, stored as the Worker Secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` (`npx wrangler secret put R2_ACCESS_KEY_ID`, then the same for the secret key). The endpoint and bucket names are public `vars` in `wrangler.jsonc`. Without the secrets, the endpoint still checks access and then answers 503 `view_links_unavailable`; `GET /ClassSubmissions` needs no R2 access.

On 2026-10-12, the user-authorized setup installed `SUPABASE_SECRET_KEY` on `viva-dev-api` using a dedicated Supabase key named `viva_dev_api`. A zero-row Data API read and secret-name read-back succeeded; the existing health/build version remained unchanged at that time. No key value is stored here or in Git. Task 6.3 subsequently reached main through PR #19; this conflict-resolution work does not independently deploy/upload or verify its hosted acceptance.

One CORS middleware serves both routers: GET/PUT/POST, Authorization/Content-Type/X-Filename, production Pages/local origins and `pr-N.viva-dev.pages.dev`, without cookie credentials. Keep this union when adding routes; two separately restrictive CORS layers can reject an otherwise valid upload or settings preflight.

## Testing as a team

Pick the lightest option that covers what you are testing.

**1. The deployed dev app (no secrets).** Open https://viva-dev.pages.dev, or run the frontend locally with the default `VITE_API_BASE_URL` from `frontend/.env.example`, and sign in with your VT account. The dev API `viva-dev-api` already holds every secret, and the WhisperX worker on CS Launch polls that same API, so an uploaded recording gets transcribed without anything on your machine. Use this for UI work and end-to-end checks.

**2. The backend on your machine.** Copy `.dev.vars.example` to `.dev.vars` and fill it in, then `uv run pywrangler dev`. Get the values from the team's private shared vault, never from chat, Git or the memory bank. A missing value only turns off its own feature (that route answers 503); the rest still works. Unit tests (`uv run pytest`) need no secrets at all.

| Variable | Needed for |
|---|---|
| `SUPABASE_SECRET_KEY` | every route that reads or writes the database |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | upload URLs, view links, transcription download links |
| `UPLOAD_TOKEN_SECRET` | `POST /UploadUrl` and `POST /CompleteUpload` |
| `TRANSCRIPTION_WORKER_SECRET` | the `/internal/transcription/*` worker routes |
| `GRADING_WORKER_SECRET` | the `/internal/grading/*` worker routes (task 13.2; a different value from the transcription secret) |

Local `pywrangler dev` still talks to the hosted Supabase project, so test with synthetic data.

**3. The transcriber alone.** The team image `ghcr.io/ulrixon/viva-transcriber` can transcribe one local file with `worker.py --file clip.wav`, with no API calls and no Hugging Face token, because the speaker model is built in. You only need GHCR read access (see `services/transcriber/README.md`).

GitHub repository secrets are readable only by workflows, not by people, so they are not a way to hand out keys.

## Workers AI

`llm/workers_ai.py` calls Cloudflare Workers AI through the Worker's `AI` binding (`wrangler.jsonc`); there is no API key. Nothing calls it. The team picked Workers AI on 2026-10-27 (see [the provider comparison](../docs/integrations/llm-provider-comparison.md)), but that choice was reopened on 2026-11-03 after the professor advised VT-hosted models instead of third-party AI APIs (`memory-bank/decisions-and-open-questions.md`). AI grading now uses VT ARC: see [ARC grading prompt](#arc-grading-prompt-task-131) below.

- `WorkersAIClient(env.AI).chat_json(messages, schema)` sends the messages with JSON Mode (`response_format` of type `json_schema`) and returns the reply as a dict. Routes get the client from the `workers_ai` dependency, which returns `503` when the binding is missing.
- The default model is `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, which is on Cloudflare's JSON Mode list. The client sends `max_tokens` 1024, because Workers AI's own default of 256 is too short for grading.
- `WorkersAIUnavailable`: no binding, or the call failed (for example, the daily free Neurons are used up). `WorkersAIOutputError`: the service reported that the model could not satisfy the schema, or the reply was not a JSON object. JSON Mode is not guaranteed and the client does not check the schema itself, so callers handle this error and check the keys they read. Neither error repeats the prompt, the reply or the binding's error text.
- `uv run pywrangler dev` needs a Cloudflare login and calls the real Workers AI service on the account you are logged into, using that account's Neurons (10,000 free per day). Send only synthetic, team-written content; real transcripts need approval first.

## ARC grading prompt (task 13.1)

`llm/grading.py` builds the VT ARC `/chat/completions` request for AI grading and checks ARC's reply. It does no I/O. Design: [docs/superpowers/specs/2026-11-18-arc-grading-prompt-design.md](../docs/superpowers/specs/2026-11-18-arc-grading-prompt-design.md).

- `build_request(questions, criteria, segments)` puts every question, rubric criterion and transcript line in the prompt, inside `<<<...>>>` blocks that the model is told are data, not instructions. Each line is flattened to one line and marker text inside data is neutralised. It raises `PromptTooLarge` above `MAX_PROMPT_CHARS`.
- `check_reply(response, criteria)` returns one `Suggestion` per criterion. Any problem (cut-off reply, bad JSON, missing or extra fields, a score that is not a level, bad citation IDs, empty or long rationale) marks every criterion `failed` with a reason code and no points. It never copies ARC's text into the reason. Whether cited IDs are real student lines of the submission is the citation checker's job (task 13.3).

To see it work, connect to the VT VPN, put `ARC_API_KEY` in `.dev.vars`, and run the synthetic mock exam (`scripts/fixtures/arc_grade_demo.json`):

```bash
(set -a; . ./.dev.vars; set +a; uv run python scripts/arc_grade_demo.py)
```

It prints the checked suggestions, never the key, prompt or raw reply. Off the VPN, ARC answers 403. A run on 2026-11-18 took about 50 seconds.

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
