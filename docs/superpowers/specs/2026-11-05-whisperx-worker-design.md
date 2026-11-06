# Polling WhisperX worker on CS Launch (design)

Date: 2026-11-05. This builds on the `feat/transcription-pipeline` branch (PR #49, Sprint 3 tasks 10.1–10.3). It replaces that branch's synchronous `POST /transcribe` service with a worker that polls the API. That settles two open decisions in `docs/superpowers/plans/2026-11-04-transcription-pipeline.md`: which trigger starts transcription, and whether the service call is synchronous or asynchronous.

## Goal

An `uploaded` submission gets its `transcripts` row and numbered `transcript_segments` through WhisperX running on CS Launch, without anyone acting by hand.

Success criteria:

- The CS Launch pod has no ingress and does not hold the Supabase secret key.
- A recording that keeps failing is claimed at most 3 times. Recordings are never modified or deleted.
- The existing `to_segments()` validation is applied at the API boundary, before anything is saved.

## Why polling instead of a Cloudflare Queue or a synchronous call

- A synchronous `/transcribe` takes about 2× the recording length on CPU. That is longer than ingress read timeouts (60–100 s) and a Queue consumer's wall time (the open decision recorded in #49).
- On Workers Free, Cloudflare Queues keeps messages for 24 hours, and this cannot be changed. A pull-consumer message that reaches `max_retries` is deleted permanently, and the pull-consumer docs do not mention dead-letter queues (Cloudflare docs, read 2026-11-05). VIVA had no Workers Paid subscription in the 2026-09-25 audit. A pod outage longer than a day would lose jobs.
- `submissions.status` and `transcripts.attempts` already record which recordings need work.

Proposed 2026-11-05 by Rahil Desai. Task 10.1 is written as a Cloudflare Queue, so this needs team agreement (see Open decisions).

## Architecture

```
CS Launch Discovery pod: whisper-worker (replicas 1, no Service, no Ingress)
  loop:
    POST {API}/internal/transcription/next   → 204, or 200 {submission_id, audio_url}
    download (existing 550 MiB cap, no redirects) → run_whisperx → utterances_from
    POST {API}/internal/transcription/result {submission_id, model, utterances}
    204, an error, or a finished job → sleep POLL_SECONDS (30), then loop
```

### Changes to #49

1. **`services/transcriber/`**
   - The FastAPI server (`/transcribe`, `/health`, the busy lock) is replaced by `worker.py`, which runs the loop above. It reuses `download`, `run_whisperx` (including the lazy model load that retries after a failure) and `utterances.py` unchanged.
   - `fastapi` and `uvicorn` are dropped from its dependencies.
   - `--file PATH` transcribes a local file and prints the utterances JSON, with no API call.
   - Env: `VIVA_API_URL` and `TRANSCRIPTION_WORKER_SECRET` are required. `HF_TOKEN`, `WHISPER_MODEL` and `DEVICE` keep their current meaning. `POLL_SECONDS` defaults to 30.
   - The worker never logs `audio_url`, because the signature is a credential.
2. **`backend/src/transcripts/pipeline.py`**
   - The HTTP `transcribe()` client is deleted.
   - `process_submission` becomes `store_transcript(submission_id, model, utterances, *, save) -> int`. It keeps the current rules: `to_segments` errors and an empty result raise `TranscriptionFailed`, and nothing is saved.
3. **`backend/src/controllers/transcription.py`** (new): two routes, both guarded by `require_worker` (item 5).
   - `POST /internal/transcription/next`:
     - If recording signing is unavailable, it returns 503 `storage_unavailable` *before* claiming, so no attempt is used up.
     - It then calls the claim RPC. No job → 204.
     - Otherwise it returns 200 `{submission_id, audio_url}`, with the URL signed for 900 seconds and `Cache-Control: no-store`.
   - `POST /internal/transcription/result`:
     - The body `{submission_id, model, utterances}` is read with the existing `read_body` (`controllers/exams.py`: 415 for a non-JSON body, 413 over 256 KiB, 422 when validation fails). `model` is a non-empty string of at most 60 characters, and `utterances` is a list.
     - It calls `store_transcript`. `TranscriptionFailed` → 422 `bad_transcript`.
     - Save results map as follows:

       | Save result | Response |
       |---|---|
       | `submission_not_found` | 404 |
       | `submission_inactive` | 409 |
       | any other failure | 503 `transcript_save_unavailable` |
       | success | 200 `{"segments": n}` |
4. **`backend/src/repositories/transcripts.py`**
   - It gains `claim_next() -> dict | None`, which calls RPC `viva_transcription_claim()`.
   - `save` keeps its signature. The PT409 code now means "submission is not active", not "transcript exists", because the claim step creates the `transcripts` row first.
5. **`backend/src/core/worker_auth.py`** (new):
   - `require_worker` reads `TRANSCRIPTION_WORKER_SECRET` from `request.scope["env"]`. If it is unset, the route returns 503, never open access.
   - It compares `Authorization: Bearer <secret>` with `hmac.compare_digest`. A mismatch returns 401 with `WWW-Authenticate: Bearer`.
   - User JWTs are never accepted, and nothing reaches the database before this check passes.
6. **Recording URL**: `storage.recordings.recordings_configured(env) -> bool` and `signed_get_url(env, key, expires_in) -> str`. Until the presigner from PR #35 is on this branch, the first returns `False`, so `next` returns 503. Wiring them up is a small change after #35 merges.
7. **`deploy/k8s/whisper-worker/`** (kustomize)
   - One Deployment with `replicas: 1`, requests `cpu: 2` and `memory: 6Gi`, limits `memory: 8Gi`, and `runAsNonRoot`.
   - A 20 Gi PVC is mounted at `/models` (`HF_HOME`).
   - Env comes from a Secret `whisper-worker`, created with `kubectl create secret` and never committed.

### Proposed RPCs (schema owner: Anil; not written here)

- `viva_transcription_claim() returns table(submission_id bigint, video_r2_key text)`: finds the oldest active submission with `status = 'uploaded'` and no `transcripts` row or `attempts < 3`. It upserts `transcripts` with `attempts = attempts + 1` and `speech_model` left at its default, then returns at most one row. `FOR UPDATE SKIP LOCKED` keeps two claims from returning the same row. The grant is server-only.
- `viva_transcript_save(p_submission_id, p_speech_model, p_full_text, p_segments)`: the signature is unchanged from #49. In one transaction it updates the claimed `transcripts` row (`speech_model`, `full_text`, `completed_at`), replaces that submission's segments, and sets `status = 'ready_for_grading'`. A replay replaces the segments rather than duplicating them. PT404 means there is no such submission; PT409 means the submission is not active. The grant is server-only.

## Error handling

| Case | Behavior |
|---|---|
| Worker crashes mid-job | `attempts` was already incremented, so a later poll claims the submission again until `attempts` reaches 3. |
| Download fails, WhisperX fails, or `/result` returns non-2xx | The worker logs the error type and status only, then sleeps and polls again. |
| Signing unavailable | `next` returns 503 `storage_unavailable` with no claim. |
| Silent recording or bad utterances | `result` returns 422, nothing is saved, and the attempt counts. |
| Submission replaced by a resubmission | 409, and nothing is written. |
| Same result posted twice | The segments are replaced, and the second post returns 200. |

## Testing

- `services/transcriber/test_worker.py` (WhisperX and HTTP stubbed):
  - 204 leads to a sleep with no download;
  - a job runs download, WhisperX and the result post in order, with the bearer token;
  - a download failure posts nothing;
  - a 5xx from `/result` does not crash the loop;
  - `audio_url` never appears in captured logs;
  - startup fails without `VIVA_API_URL` or the secret;
  - `--file` makes no HTTP calls.

  The existing download, utterance and model-retry tests are kept.
- `backend/tests/test_transcription_routes.py`:
  - Auth on both routes: no header, a wrong secret, and a valid user JWT each return 401 with no RPC call. An unset server secret returns 503. A repeated result post with a bad secret still returns 401.
  - `next`: no signer → 503 before any claim; no job → 204; a job → 200 with a 900 s URL and `no-store`.
  - `result`: 422 for a malformed body, 413 for an oversized body, 422 `bad_transcript` for bad or empty utterances, 404, 409, 503, and 200 with the segment count.
- `backend/tests/test_route_guards.py`: the new routes go in a `WORKER` set that the matrix test includes, so they are not missed.
- `backend/tests/test_transcripts_repository.py`: `claim_next` covers no job, one job, not configured, and an unknown code mapping to unavailable, plus the new PT409 meaning.
- `backend/tests/test_transcript_pipeline.py`: the existing `process_submission` tests are moved to `store_transcript`, and the HTTP client tests are deleted with the client.
- Manual checks, not in CI:
  - `docker build`;
  - `--file` on a short public mock-exam clip;
  - `kubectl kustomize deploy/k8s/whisper-worker`;
  - once the project exists, `kubectl apply --dry-run=server -k`.

## Open decisions

- Open decision: does task 10.1 become status polling instead of a Cloudflare Queue? Options: polling / a Queue on Workers Paid / a Queue on Free with a sweeper. Interim: build this on the draft PR; nothing is deployed.
- Open decision: what does a submission show after 3 failed claims? This is owned by task 10.4 (Anil). Options: `error` with a message / stay `uploaded`. Interim: it stays `uploaded` with `attempts = 3`, and the recording is kept.
- Open decision: who may re-run a transcription? Interim: nobody through the API; only the worker secret can claim jobs.

## Dependencies

- Dependency: the `viva_transcription_claim` and updated `viva_transcript_save` RPCs. Anil must provide them as schema owner.
- Dependency: the presigner and recordings binding from PR #35, for `signed_get_url`.
- Dependency: submission rows created by `/CompleteUpload` (C1, Anil).
- Dependency: a CS Launch Discovery project and kubeconfig. Rahil must create them in Rancher, which is only reachable on campus or the VPN.
- Dependency: `TRANSCRIPTION_WORKER_SECRET` on the `viva-dev-api` Worker. Deploying to that shared Worker needs explicit authorization.

## Unverified

- Discovery quota for 6 Gi of memory, outbound access to `huggingface.co` and R2, and the node architecture (the image is `linux/amd64`).
- Whether VIVA is still on Workers Free (last checked 2026-09-25).
- Whether 256 KiB holds the longest exam's utterances (a 60-minute transcript is estimated at roughly 100 KiB of JSON).
- Whether CPU throughput of about 0.5× real time (task 10.6) is acceptable for exam volume.
