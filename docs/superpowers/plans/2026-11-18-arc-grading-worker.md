# ARC Grading Worker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A CS Launch worker (`services/grader/`) that claims a grading job from the VIVA API, sends the API-built request to ARC once, and posts ARC's reply or a reason code back.

**Architecture:** Thin worker, copied in shape from `services/transcriber/worker.py`: `/next` gives `{job_id, request}`, the worker guards the request, calls `${ARC_API_BASE_URL}/chat/completions` with a 180 s wait, and posts `{job_id, response}` or `{job_id, error}` to `/result` with up to 3 tries. The API (slice B) builds and checks; the worker never retries ARC.

**Tech Stack:** Python 3.13, httpx 0.28.1, pytest with `httpx.MockTransport`, uv, Docker (`python:3.13-slim`).

**Spec:** `docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md`

**Branch / worktree:** `feat/arc-grading-worker` from `origin/feat/arc-grading-prompt` (PR #71 open), at `../VIVA-arc-grading-worker` (outside the repo).

## Global Constraints

- Endpoints: `POST {VIVA_API_URL}/internal/grading/next`, `POST {VIVA_API_URL}/internal/grading/result`, header `Authorization: Bearer <GRADING_WORKER_SECRET>`.
- ARC URL: `ARC_API_BASE_URL` (default `https://llm-api.arc.vt.edu/api/v1`, must start with `https://`) + `/chat/completions`; header `Authorization: Bearer <ARC_API_KEY>`. The API never supplies a URL.
- Guards: `job_id` matches `^[0-9]+$`; `request` is a dict; `request["model"] == "gpt-oss-120b"`; `len(json.dumps(request)) <= 300_000`. Failure → `error: "bad_job"`, no ARC call. Bad `job_id` → no ARC call and no result post.
- ARC wait: `httpx.Timeout(180, connect=10)`. One call, no retry.
- Reason codes, exactly: `bad_job`, `arc_timeout`, `arc_unreachable`, `arc_http_<status>`, `arc_bad_json`.
- `/result`: up to 3 tries, sleep `5 * attempt` between; stop on any 4xx.
- Logs: job ID, reason code, HTTP status, elapsed seconds only. `logging.getLogger("httpx")` at WARNING. Never the key, secret, request body or ARC reply.
- Env: `VIVA_API_URL`, `GRADING_WORKER_SECRET`, `ARC_API_KEY` required (exit at start if unset); `ARC_API_BASE_URL`, `POLL_SECONDS` (default 30) optional.
- Fixtures synthetic only. No Claude co-author on commits. No push, PR, `kubectl`, `deploy.sh` or workflow change without Rahil's OK.

## Review Focus

1. ARC answers 200 with an HTML or non-object body (VPN/proxy page) → `arc_bad_json`, not a crash. Test in Task 1.
2. A wrong worker secret (`/next` 401) → logged status, no ARC call, worker sleeps. Test in Task 2.
3. ARC 429 (20 in-flight slots full) → `arc_http_429` posted, no retry. Test in Task 1.
4. `/result` 5xx then 200 → retried and stored; 409 (job no longer running) → one try only. Test in Task 2.
5. The key, secret and transcript text never reach logs on any failure path. Test in Task 2 (caplog over every path).

---

### Task 1: Guards and the ARC call

**Files:**
- Create: `services/grader/pyproject.toml` (copy transcriber's: name `viva-grader`, `httpx==0.28.1`, dev `pytest`, `package = false`, `pythonpath = ["."]`; no asr group or torch index), `services/grader/uv.lock` (`uv lock`), `services/grader/worker.py`
- Test: `services/grader/test_worker.py`

**Interfaces:**
- Produces: `ARC_MODEL = "gpt-oss-120b"`, `MAX_BODY_CHARS = 300_000`, `ARC_TIMEOUT = httpx.Timeout(180, connect=10)`;
  `valid_job_id(job_id: object) -> bool`;
  `valid_request(request: object) -> bool`;
  `grade(client: httpx.Client, arc_url: str, arc_key: str, job_id: str, request: object) -> dict` — returns the `/result` body: `{"job_id", "response"}` or `{"job_id", "error"}`. `arc_url` is the full `.../chat/completions` URL.

- [ ] **Step 1: Write failing tests** (ARC mocked with `httpx.MockTransport`; constants `KEY = "arc-key-synthetic"`, `ARC = "https://arc.example/api/v1/chat/completions"`, `REQUEST = {"model": "gpt-oss-120b", "messages": [{"role": "user", "content": "synthetic"}]}`)
  - `test_valid_job_id`: `"12"` true; `"12a"`, `""`, `12`, `None` false.
  - `test_valid_request_rejects`: non-dict, missing `model`, `model="gpt-4o"`, body over 300,000 chars → false; `REQUEST` → true.
  - `test_grade_bad_request_skips_arc`: `grade(..., "7", {"model": "x"})` == `{"job_id": "7", "error": "bad_job"}` and the transport saw 0 requests.
  - `test_grade_posts_body_to_arc_with_key`: one POST to `ARC`, `Authorization == f"Bearer {KEY}"`, JSON body == `REQUEST`; returns `{"job_id": "7", "response": {...}}` with ARC's JSON unchanged.
  - `test_grade_timeout`: handler raises `httpx.ReadTimeout` → `error == "arc_timeout"`; exactly 1 request.
  - `test_grade_unreachable`: handler raises `httpx.ConnectError` → `"arc_unreachable"`.
  - `test_grade_http_error`: 429 → `"arc_http_429"`, 1 request; 500 → `"arc_http_500"`.
  - `test_grade_bad_json`: 200 with `text="<html>"` → `"arc_bad_json"`; 200 with `json=[1]` → `"arc_bad_json"`.
  - `test_grade_uses_180s_timeout`: `request.extensions["timeout"]` read == 180, connect == 10.

- [ ] **Step 2: Run, expect failures**
  `cd services/grader && uv run pytest -q` → FAIL (`worker` has no `grade`).

- [ ] **Step 3: Implement** `valid_job_id`, `valid_request`, `grade` in `worker.py`. Map `httpx.TimeoutException` → `arc_timeout`, other `httpx.HTTPError` → `arc_unreachable`, non-200 → `arc_http_<status>`, `ValueError` or non-dict JSON → `arc_bad_json`. Pass `timeout=ARC_TIMEOUT` on the call. Module docstring states the thin-worker role and the spec path.

- [ ] **Step 4: Run, expect pass**
  `uv run pytest -q` → all pass.

- [ ] **Step 5: Commit**
  `git add services/grader/pyproject.toml services/grader/uv.lock services/grader/worker.py services/grader/test_worker.py && git commit -m "feat(grader): guard grading jobs and call ARC once (task 13.2)"`

### Task 2: Poll loop, result posting, entry point and image

**Files:**
- Modify: `services/grader/worker.py`, `services/grader/test_worker.py`
- Create: `services/grader/Dockerfile` (transcriber's minus ffmpeg, the asr group, the HF secret step and model env; `COPY worker.py ./`; non-root `USER 1000`; `CMD ["uv", "run", "--no-sync", "python", "worker.py"]`), `services/grader/.dockerignore` (`.venv/`), `services/grader/README.md` (what it does, env vars, contract summary, local test command, "deploy needs Rahil's OK")

**Interfaces:**
- Consumes: `valid_job_id`, `grade` from Task 1.
- Produces: `RESULT_TRIES = 3`;
  `post_result(client: httpx.Client, base: str, headers: dict, body: dict) -> bool`;
  `poll_once(client: httpx.Client, api_url: str, secret: str, arc_url: str, arc_key: str) -> bool` — True only when a result was stored;
  `main(argv: list[str] | None = None) -> int`.

- [ ] **Step 1: Write failing tests** (API and ARC in one `MockTransport` routed by host; monkeypatch `worker.time.sleep` to record calls)
  - `test_no_job`: `/next` 204 → False, no ARC call.
  - `test_bad_secret`: `/next` 401 → False, no ARC call, log contains `401`.
  - `test_unusable_next`: 200 with `{}`, with `{"job_id": "x1", "request": REQUEST}` → False, no ARC call, no `/result` post.
  - `test_happy_path`: `/next` gives job `"7"`; ARC 200 → `/result` body `{"job_id": "7", "response": ...}`, `Authorization == "Bearer <secret>"` on both API calls; returns True.
  - `test_timeout_reported`: ARC raises `ReadTimeout` → `/result` body `{"job_id": "7", "error": "arc_timeout"}`, returns True (result stored), ARC called once.
  - `test_bad_job_reported`: request with `model="other"` → `/result` error `bad_job`, ARC not called.
  - `test_result_retries_5xx`: `/result` 503, 503, 200 → True, 3 posts, sleeps `[5, 10]`.
  - `test_result_stops_on_4xx`: `/result` 409 → False, 1 post.
  - `test_result_gives_up`: `/result` 503 ×3 → False, 3 posts.
  - `test_logs_hold_no_secrets`: run timeout, bad JSON, 409 and happy paths with caplog at DEBUG; assert `KEY`, `SECRET` and `"synthetic"` (the message content) never appear in `caplog.text`.
  - `test_main_requires_env`: each of `VIVA_API_URL`, `GRADING_WORKER_SECRET`, `ARC_API_KEY` unset → `SystemExit` naming it; `ARC_API_BASE_URL="http://arc.example"` → `SystemExit`.

- [ ] **Step 2: Run, expect failures**
  `uv run pytest -q` → FAIL (`poll_once` undefined).

- [ ] **Step 3: Implement** `post_result`, `poll_once`, `main` following transcriber's `poll_once`/`main` shape. `poll_once` logs `job %s: %s in %.0fs` (job ID, `error` or `"ok"`, elapsed). `main` builds `arc_url = base.rstrip("/") + "/chat/completions"`, loops `poll_once` and sleeps `POLL_SECONDS` after False.

- [ ] **Step 4: Run, expect pass; build the image**
  `uv run pytest -q` → all pass.
  `docker build -t viva-grader:local services/grader` → succeeds (skip and say so if Docker is not running).

- [ ] **Step 5: Commit**
  `git add services/grader && git commit -m "feat(grader): poll grading jobs and report ARC results (task 13.2)"`

### Task 3: Docs and shared memory

**Files:**
- Create: `docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md`, `docs/superpowers/plans/2026-11-18-arc-grading-worker.md` (copied from the scratchpad)
- Propose (wait for Rahil's approval before writing): `memory-bank/tasks/task-13-2-arc-grading-call.md`, `memory-bank/active-context.md`, `memory-bank/progress.md` lines for slice A and its open decisions and dependencies.

- [ ] **Step 1:** Copy spec and plan; `git add docs/superpowers && git commit -m "docs: grading worker design and plan (task 13.2)"`.
- [ ] **Step 2:** Show the proposed memory-bank edits; apply and commit only after approval.

## Deferred to slice B (not in this plan)

Routes, SQL, `require_worker` by secret name, negative auth tests per route, duplicate start, 409 on approved grades, `check_reply` failures never saved as scores, digit-string asserts on Segment/Criterion IDs before `build_request`.
