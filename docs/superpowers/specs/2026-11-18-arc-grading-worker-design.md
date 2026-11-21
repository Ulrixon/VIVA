# Task 13.2, slice A: ARC grading worker

Owner: Rahil Desai. Sprint 4. Sheet done-check for 13.2: "Start preliminary grading, then demonstrate timeout handling." Builds on 13.1 (PR #71, `backend/src/llm/grading.py`).

## Intent

When a grader clicks "Start preliminary grading", ARC drafts a score per criterion. ARC answers only from the VT network (403 off it), so the call runs in a worker on CS Launch that pulls jobs from the API, like `services/transcriber/` (Rahil Desai, 2026-11-18). A live call took about 52 s, so the worker waits up to 180 s. A timeout or failure becomes a reason code, and the backend marks the criteria `failed`; the grader still scores by hand.

## Goals / non-goals / anti-goals

- Goal: `services/grader/` worker that claims a job, sends the API-built request to ARC, and posts ARC's reply or a reason code back. Unit tests mock both the API and ARC.
- Goal: fix the internal contract (`/next`, `/result`) that slice B and the schema owner's SQL must support.
- Non-goals: backend routes and SQL (slice B; SQL owner Anil Kommineni), the 13.3 citation checker (Anil), the button and banner (slice C), showing suggestions (13.5, Cheng-Shun Chuang), the image workflow and Kubernetes manifest (later step, needs Rahil's OK).
- Anti-goals: the ARC key leaving the worker or going anywhere but ARC; transcript text, prompts or ARC replies in logs; the worker retrying ARC and burning ARC's 20 in-flight slots; a worker that runs any prompt the API hands it.

## Approaches

1. **Thin worker (chosen by Rahil, 2026-11-18).** The API runs `build_request` in `/next` and `check_reply` (then 13.3, then save) in `/result`; the worker only adds the key and calls ARC. Prompt changes ship with the auto-deployed backend, the reply check runs once at the `/result` trust boundary, and its tests run in CI.
2. Thick worker: the worker builds and checks. Rejected: every prompt fix needs a manual `kubectl` redeploy, the image build context (`services/<name>` only) cannot reach `grading.py`, CI does not run worker tests, and the API must re-check the reply anyway.
3. Worker reads Supabase itself. Rejected: a second holder of a database key; the transcriber holds only a shared secret.

## Contract

All calls send `Authorization: Bearer <GRADING_WORKER_SECRET>`.

`POST {VIVA_API_URL}/internal/grading/next`
- `204`: no job. Sleep `POLL_SECONDS` (default 30).
- `200`: `{"job_id": "<digits>", "request": {<chat-completions body from build_request>}}`.

`POST {VIVA_API_URL}/internal/grading/result`, exactly one of:
- `{"job_id": "...", "response": {<ARC's JSON reply, unchanged>}}`
- `{"job_id": "...", "error": "<reason>"}` with reason in: `bad_job` (guard rejected the request), `arc_timeout`, `arc_unreachable`, `arc_http_<status>`, `arc_bad_json`.

Rules the API side must meet (slice B): the job lease is longer than the worker's ARC wait (proposal: 300 s lease for a 180 s wait); replaying a `/result` is safe; a `/result` for an unknown or no-longer-running job is a 4xx, which the worker does not retry.

## Worker behaviour

1. Claim with `/next`. On a network error or unusable reply, log the HTTP status and sleep.
2. Guards, before ARC is called:
   - The ARC URL comes only from the worker's environment (`ARC_API_BASE_URL`, default `https://llm-api.arc.vt.edu/api/v1`, must be `https`) plus `/chat/completions`. The API sends a body, never a URL.
   - `job_id` is a digit string, `request` is an object, `request["model"] == "gpt-oss-120b"`, and the serialized body is at most 300,000 characters (13.1's prompt limit is 200,000). Otherwise post `bad_job` and do not call ARC.
3. Call ARC once with `httpx.Timeout(180, connect=10)`. No retry: retries are the API's decision (attempts, lease).
4. Post the result with up to 3 tries and backoff, like the transcriber; stop on a 4xx.
5. One job at a time. Scale with replicas.

Logs carry only the job ID, reason code, HTTP status and elapsed seconds. The `httpx` logger is set to WARNING. The key, request body and ARC reply are never logged or put in error text.

Configuration (environment only; the key comes from a Kubernetes Secret in namespace `viva-rdesai`, never the image): `VIVA_API_URL`, `GRADING_WORKER_SECRET`, `ARC_API_KEY`, optional `ARC_API_BASE_URL`, `POLL_SECONDS`. Missing required values stop the process at start.

## Decisions and dependencies

- Ruling (Claude's proposal): a separate `GRADING_WORKER_SECRET`, not the transcription secret, so one leaked worker secret does not open the other queue. Slice B parameterises `require_worker` by secret name.
- Ruling (Claude's proposal): 180 s ARC wait (52 s observed; Rahil asked for at least 120 s).
- Ruling (Claude's proposal): copy the transcriber's small poll/post pattern instead of sharing a module; the two images build from separate folders.
- Dependency: `/internal/grading/next` and `/result`, the job table, claim/result and suggestion-save SQL — slice B (Rahil) and schema owner Anil Kommineni.
- Dependency: an image workflow and a Kubernetes Deployment plus Secret — later step, needs Rahil's explicit OK before any `kubectl apply` or workflow secret change.
- Known gap: CI does not run `services/*` tests (true for the transcriber today); worker tests run locally.

## Left to the builder

Function names, test layout and the backoff values, following `services/transcriber/`.
