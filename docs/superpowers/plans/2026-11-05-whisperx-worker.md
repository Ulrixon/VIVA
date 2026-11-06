# Polling WhisperX Worker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace PR #49's synchronous transcriber with a CS Launch worker that polls two internal API routes, and save the result through the existing `to_segments` and `TranscriptsRepository`.

**Architecture:** `services/transcriber/worker.py` loops: `next` → download → WhisperX → `result`. The API owns validation and the database through the server-only RPCs. The worker holds only a shared secret. Kubernetes manifests in `deploy/k8s/whisper-worker/` run one replica with no ingress.

**Tech Stack:** Backend: FastAPI + httpx (installed), pytest via `uv run pytest`. Worker: Python 3.13 + httpx + WhisperX 3.8.6 (existing `services/transcriber` project). kustomize via `kubectl kustomize`.

**Spec:** `docs/superpowers/specs/2026-11-05-whisperx-worker-design.md`

## Global Constraints

- Branch `feat/transcription-pipeline` (PR #49, draft). Merging deploys `viva-dev-api`, so the PR stays a draft.
- No new backend dependencies. The worker drops `fastapi` and `uvicorn`, and adds nothing.
- Do not edit `database/viva_schema.sql`, write the RPCs (Anil), implement 10.4 or 10.5, or edit `eval/speaker_labels/`.
- Env names: `TRANSCRIPTION_WORKER_SECRET`, `VIVA_API_URL`, `HF_TOKEN`, `WHISPER_MODEL`, `DEVICE`, `POLL_SECONDS` (default 30).
- Routes are `POST /internal/transcription/next` and `POST /internal/transcription/result`. The signed URL expiry is 900 seconds.
- Error shape is the house `{"detail","code"}` via `CodedHTTPException`. Codes: `storage_unavailable`, `bad_transcript`, `submission_not_found`, `submission_inactive`, `transcript_save_unavailable`, `worker_auth_unavailable`.
- Never log or echo a signed URL, the secret, or database messages. No student media in tests.
- Commits list only Rahil as author (no co-author lines). Commit only after Rahil approves each commit.

## Review Focus

1. A user JWT (even an instructor's) sent to an internal route must get 401 with no RPC call, so a stolen browser token cannot claim jobs. Test in Task 1.
2. If signing is unavailable, `next` must return 503 *without* calling the claim RPC, so outages don't use up the 3 attempts. Test in Task 3.
3. The secret is set but empty (`""`) in the Worker env: the route must return 503, not accept `Bearer `. Test in Task 1.
4. The worker gets a `/next` reply that is 200 but has the wrong shape, or is not JSON. It must log and sleep, never crash the loop or post a result. Test in Task 4.
5. The worker's log line for any failure contains no `audio_url` or query string. Test in Task 4.

---

### Task 1: Worker secret guard

**Files:**
- Create: `backend/src/core/worker_auth.py`
- Test: `backend/tests/test_worker_auth.py`

**Interfaces:**
- Produces: `require_worker(request: Request) -> None`, a FastAPI dependency. It raises `CodedHTTPException(503, "Transcription worker auth is not configured", "worker_auth_unavailable")` when `getattr(request.scope.get("env"), "TRANSCRIPTION_WORKER_SECRET", None)` is missing or empty. It raises `HTTPException(401, "Invalid worker token", headers={"WWW-Authenticate": "Bearer"})` unless `hmac.compare_digest(header.encode(), f"Bearer {secret}".encode())`. Task 3 uses it as `Worker = Depends(require_worker)`.

- [ ] **Step 1: Write the failing tests.** These use a throwaway FastAPI app with one `POST /probe` route depending on `require_worker`, and `TestClient(lambda scope, receive, send: app({**scope, "env": ENV}, receive, send))`, where `ENV = SimpleNamespace(TRANSCRIPTION_WORKER_SECRET="s3cret-synthetic")`.
  - `test_accepts_matching_secret` → 200.
  - `test_rejects_missing_header`, `test_rejects_wrong_secret` and `test_rejects_user_jwt` (header `Bearer eyJ...synthetic`) → each 401, with `www-authenticate == "Bearer"`.
  - `test_unset_secret_is_503` and `test_empty_secret_is_503` (with `Authorization: Bearer `) → 503 with `code == "worker_auth_unavailable"`.
- [ ] **Step 2: Run them and confirm they fail.** Run `cd backend && uv run pytest tests/test_worker_auth.py -q`. Expected: an ImportError for `core.worker_auth`.
- [ ] **Step 3: Implement `require_worker`** in `backend/src/core/worker_auth.py` as specified in Interfaces.
- [ ] **Step 4: Run them and confirm they pass.** Same command. Expected: 6 passed.
- [ ] **Step 5: Commit** (after Rahil approves). `git add backend/src/core/worker_auth.py backend/tests/test_worker_auth.py && git commit -m "feat: shared-secret guard for transcription worker routes (task 10.1)"`

### Task 2: Store transcripts from utterances, and claim jobs

**Files:**
- Modify: `backend/src/transcripts/pipeline.py`: delete `transcribe()` and the httpx import; rename `process_submission` to `store_transcript`; rewrite the module docstring to describe polling.
- Modify: `backend/src/repositories/transcripts.py`: add `claim_next`, change the PT409 meaning, and update the docstring's proposed RPCs to match the spec.
- Test: `backend/tests/test_transcript_pipeline.py`, `backend/tests/test_transcripts_repository.py`

**Interfaces:**
- Produces: `async store_transcript(submission_id: str, model: str, utterances: list, *, save) -> int`. It raises `TranscriptionFailed` on `to_segments` `ValueError` or when there are no segments, and returns the segment count after `await save(submission_id, model, segments)`.
- Produces: `TranscriptsRepository.claim_next() -> dict | None`. It POSTs `{}` to `/rest/v1/rpc/viva_transcription_claim` with the same headers as `save`. It returns `{"submission_id": str, "video_r2_key": str}` for a one-row list reply and `None` for `[]`. It raises `TranscriptSaveFailed("not_configured")` when the URL or key is missing, and `TranscriptSaveFailed("unavailable")` for a network error, a non-200 reply, or a malformed reply.
- Changes: the `CODES` entry PT409 becomes `(409, "submission_inactive")`, and PT404 becomes `(404, "submission_not_found")` (already so).

- [ ] **Step 1: Update the tests.**
  - In `test_transcript_pipeline.py`, delete `call_transcribe`, `install` and the three `test_transcribe_*` tests.
  - Change `run()` to call `store_transcript("42", "large-v3", result["utterances"], save=fake_save)`, and keep `test_process_saves_segments`, `test_no_speech_fails_and_saves_nothing` and `test_malformed_utterance_fails_and_saves_nothing` under `test_store_*` names with unchanged assertions.
  - In `test_transcripts_repository.py`, add:
    - `test_claim_returns_job`: reply `[{"submission_id": 42, "video_r2_key": "recordings/42.webm"}]` → `{"submission_id": "42", "video_r2_key": "recordings/42.webm"}`, with the URL ending in `viva_transcription_claim`;
    - `test_claim_none` (`[]` → `None`);
    - `test_claim_not_configured`;
    - `test_claim_malformed_is_unavailable` (reply `{"x": 1}`);
    - `test_claim_network_error`.
  - Change the PT409 expectation to `"submission_inactive"`.
- [ ] **Step 2: Run them and confirm they fail.** Run `cd backend && uv run pytest tests/test_transcript_pipeline.py tests/test_transcripts_repository.py -q`. Expected: an ImportError for `store_transcript`, and the claim tests fail.
- [ ] **Step 3: Implement** `store_transcript` and `claim_next` as specified in Interfaces. `submission_id` is converted with `str()`.
- [ ] **Step 4: Run them and confirm they pass.** Same command, then the whole suite with `uv run pytest -q`. Expected: all pass. No other module imports `transcribe` or `process_submission`; confirm with `grep -rn "process_submission\|pipeline import transcribe" src tests`, which should print nothing.
- [ ] **Step 5: Commit** (after approval). `git commit -m "feat: store transcripts from posted utterances and claim jobs (tasks 10.1, 10.3)"`

### Task 3: Internal transcription routes

**Files:**
- Create: `backend/src/storage/recordings.py`
- Create: `backend/src/controllers/transcription.py`
- Modify: `backend/src/app.py` (`include_router`)
- Modify: `backend/tests/test_route_guards.py`: add a `WORKER` set; the matrix assert becomes `api_routes() == set(ROUTES) | PUBLIC | WORKER`.
- Test: `backend/tests/test_transcription_routes.py`

**Interfaces:**
- Consumes: `require_worker` (Task 1); `store_transcript` and `TranscriptionFailed` (Task 2); `TranscriptsRepository.claim_next`, `.save` and `TranscriptSaveFailed` (Task 2); `read_body` from `controllers/exams.py`.
- Produces:
  - `storage.recordings.recordings_configured(env) -> bool` and `signed_get_url(env, key: str, expires_in: int) -> str`. On this branch the first returns `False` and the second raises `NotImplementedError`. Both carry the comment `# shortcut: no presigner until PR #35 merges; wire presign_url and the RECORDINGS_BUCKET check here then.`
  - The schema `TranscriptResult(BaseModel)`: `submission_id: str` (pattern `^[1-9][0-9]{0,18}$`), `model: str` (1–60 characters), `utterances: list`, and `cross_field_error(self) -> None` returning `None` (required by `read_body`).
  - The routes `POST /internal/transcription/next` and `POST /internal/transcription/result`, as in spec item 3. The repository comes from a dependency `transcripts_repository(request) -> TranscriptsRepository(request.scope.get("env"))`, so tests can override it.

- [ ] **Step 1: Write the failing tests** in `test_transcription_routes.py`. Override `transcripts_repository` with a fake that records calls, and monkeypatch `signed_get_url`.
  - `test_next_signing_unavailable_503_without_claim`: `recordings_configured` returns `False` → 503 `storage_unavailable`, and the fake records 0 claims.
  - `test_next_no_job_204`.
  - `test_next_returns_job`: the claim returns `{"submission_id": "42", "video_r2_key": "recordings/42.webm"}` → 200 `{"submission_id": "42", "audio_url": <signer value>}`, `cache-control == "no-store"`, and the signer is called with `expires_in=900`.
  - `test_next_claim_failure_503`.
  - `test_result_saves_and_counts`: two utterances → 200 `{"segments": 2}`.
  - `test_result_bad_utterances_422` (`end < start`) and `test_result_no_speech_422`: both return `code == "bad_transcript"`, with no save.
  - `test_result_malformed_body_422` (missing `model`).
  - `test_result_oversized_413` (body over 256 KiB).
  - `test_result_not_found_404`, `test_result_inactive_409` and `test_result_save_unavailable_503`, mapped from `TranscriptSaveFailed` codes.
  - `test_both_routes_reject_user_jwt_without_rpc`: parametrized over both routes; a valid-looking user JWT returns 401, and the fake records 0 calls.
- [ ] **Step 2: Add the routes to `WORKER` in `test_route_guards.py`.** Run `cd backend && uv run pytest tests/test_transcription_routes.py tests/test_route_guards.py -q`. Expected: the new tests fail (404, or import errors).
- [ ] **Step 3: Implement** `recordings.py`, `controllers/transcription.py` and the `app.py` router line. In `next`, the order is: `recordings_configured(env)` → `claim_next()` → `signed_get_url(...)`.
- [ ] **Step 4: Run them and confirm they pass.** Same command, then `uv run pytest -q`. Expected: all pass, and the guard matrix includes the new routes.
- [ ] **Step 5: Commit** (after approval). `git commit -m "feat: internal next/result routes for the transcription worker (tasks 10.1, 10.3)"`

### Task 4: Polling worker replaces the HTTP transcriber

**Files:**
- Create: `services/transcriber/worker.py`
- Delete: `services/transcriber/app.py` (move `download`, `DownloadFailed`, `MAX_BYTES` and `run_whisperx` into `worker.py` unchanged)
- Modify: `services/transcriber/pyproject.toml` (remove `fastapi` and `uvicorn`), `uv.lock` (`uv lock`), `Dockerfile` (`COPY worker.py utterances.py`; `CMD ["uv","run","--no-sync","python","worker.py"]`; remove `EXPOSE`), `README.md`
- Test: rename `services/transcriber/test_app.py` to `test_worker.py`

**Interfaces:**
- Produces:
  - `poll_once(client: httpx.Client, api_url: str, secret: str) -> bool`. It returns `True` when it ran a job, whether or not that job succeeded, and `False` on 204 or any `/next` failure. It never raises for HTTP, download or WhisperX errors. It logs `type(error).__name__` and status codes only.
  - `main(argv: list[str] | None = None) -> int`. With `--file PATH` it prints `json.dumps({"model": MODEL, "utterances": ...})` and makes no HTTP calls. Otherwise it requires `VIVA_API_URL` and `TRANSCRIPTION_WORKER_SECRET` (`SystemExit` with a message if missing) and loops `poll_once`, sleeping `POLL_SECONDS` after any `False`.
- Wire format posted to `/result`: `{"submission_id", "model", "utterances"}`, where `utterances` is `utterances_from(segments, 0)`.

- [ ] **Step 1: Write the failing tests.** Keep `test_utterances_*`, `test_download_rejects_oversize`, `test_download_http_error` and `test_failed_model_load_is_retried`, with imports changed to `worker`. Delete the HTTP-endpoint tests: token, 422, busy and health. Add these, using `httpx.Client(transport=MockTransport(...))` and monkeypatched `download` and `run_whisperx`:
  - `test_no_job_returns_false_without_download`
  - `test_job_downloads_transcribes_and_posts`: a bearer token on both calls, and the posted body has `submission_id "42"`, `model` and one utterance.
  - `test_download_failure_posts_nothing`
  - `test_result_5xx_does_not_raise`
  - `test_bad_next_reply_does_not_raise`: non-JSON, and JSON without `audio_url`.
  - `test_logs_never_contain_url`: `caplog` over the failure cases has no `sig=` and no `audio_url` value.
  - `test_main_requires_env`
  - `test_file_mode_makes_no_http_calls`
- [ ] **Step 2: Run them and confirm they fail.** Run `cd services/transcriber && uv run --group dev pytest -q`. Expected: an ImportError for `worker`.
- [ ] **Step 3: Implement `worker.py`, delete `app.py`, then update the dependencies, lockfile, Dockerfile and README.** The README sections become Worker, Configuration (table plus `VIVA_API_URL`, `TRANSCRIPTION_WORKER_SECRET`, `POLL_SECONDS`), Run and CS Launch status.
- [ ] **Step 4: Run them and confirm they pass.** Same command. Expected: all pass. Then `grep -rn "fastapi\|uvicorn\|TRANSCRIBER_TOKEN" services/transcriber` should print nothing.
- [ ] **Step 5: Build the image.** Run `cd services/transcriber && docker build -t viva-transcriber .`. Expected: exit 0. Then `docker run --rm viva-transcriber` with no env should exit non-zero with the missing-env message. Record both results. A real `--file` run needs `HF_TOKEN` and Rahil's go-ahead; it is optional here.
- [ ] **Step 6: Commit** (after approval). `git commit -m "feat: polling WhisperX worker replaces the synchronous transcriber (task 10.2)"`

### Task 5: CS Launch manifests

**Files:**
- Create: `deploy/k8s/whisper-worker/kustomization.yaml`, `deployment.yaml`, `pvc.yaml`
- Modify: `services/transcriber/README.md` (deploy commands: `kubectl create secret generic whisper-worker --from-literal=...`, `kubectl apply -k deploy/k8s/whisper-worker`)

**Interfaces:**
- Deployment `whisper-worker`:
  - Image `container.cs.vt.edu/<project>/viva-transcriber:<tag>`, set via the kustomize `images:` entry, so only `kustomization.yaml` changes per release.
  - `replicas: 1`, `strategy: Recreate` (a ReadWriteOnce PVC can't attach to two pods).
  - Resources: requests `cpu: "2"` and `memory: 6Gi`, limit `memory: 8Gi`.
  - `securityContext`: `runAsNonRoot: true`, `runAsUser: 1000`, `allowPrivilegeEscalation: false`.
  - `envFrom: secretRef whisper-worker`, and `VIVA_API_URL` as a plain env value.
  - Volume `models` → PVC `whisper-models` at `/models`.
  - No Service, no Ingress.
- PVC `whisper-models`: 20Gi, `ReadWriteOnce`.

- [ ] **Step 1: Render.** Run `kubectl kustomize deploy/k8s/whisper-worker`. Expected: exit 0, and the output has `kind: Deployment` and `kind: PersistentVolumeClaim`, with no `kind: Service` or `kind: Ingress`. Check with `kubectl kustomize deploy/k8s/whisper-worker | grep -E "^kind:"`.
- [ ] **Step 2: Check the non-root user.** The Dockerfile must create and switch to UID 1000 (`RUN useradd -u 1000 -m app && chown -R app /app` and `USER 1000`), so `runAsNonRoot` can start. Rebuild the image, then run `docker run --rm --entrypoint id viva-transcriber`. Expected: `uid=1000`.
- [ ] **Step 3: Commit** (after approval). `git commit -m "feat: CS Launch manifests for the whisper worker (task 10.2)"`
- [ ] **Step 4: Live check (blocked; Rahil, manual).** Once the Discovery project exists: `kubectl apply --dry-run=server -k deploy/k8s/whisper-worker`. Record the result or the blocker in the PR.

### Task 6: Ledger and PR description

**Files:**
- Modify: `docs/superpowers/plans/2026-11-04-transcription-pipeline.md` (ledger only)

- [ ] **Step 1: Update the ledger.**
  - The trigger and synchronous-vs-asynchronous open decisions now point to the 2026-11-05 spec: "Proposed: status polling (spec 2026-11-05); needs team agreement".
  - Add the claim RPC Dependency and the new PT409 meaning.
- [ ] **Step 2: Draft memory-bank changes for Rahil to approve** (`active-context.md`, `progress.md`, `decisions-and-open-questions.md`). Show them as a diff in chat, and apply them only after approval.
- [ ] **Step 3: Draft the new PR #49 description** (summary, scope, open decisions before rulings, dependencies, verification with the exact commands and counts from Tasks 1–5). Show it to Rahil, and update the PR only after approval. CI status is reported only from a completed run for the pushed HEAD SHA.
