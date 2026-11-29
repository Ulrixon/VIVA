# Grading worker (task 13.2)

Polls the VIVA API for a preliminary-grading job, sends it to the VT ARC LLM once, and posts ARC's reply or a reason code back. It runs on CS Launch because ARC answers only on the VT network. Design: `docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md`.

The API builds the request (`backend/src/llm/grading.py`, `build_request`) and checks the reply (`check_reply`, then the citation checker). The worker only adds the ARC key, and it refuses any request whose `model` is not `gpt-oss-120b` or whose body is over 300,000 characters.

## Contract

All calls send `Authorization: Bearer <GRADING_WORKER_SECRET>`.

- `POST /internal/grading/next`: `204` (no job) or `200 {"job_id": "<digits>", "request": {...}}`.
- `POST /internal/grading/result`: `{"job_id", "response": <ARC reply>}` or `{"job_id", "error": <reason>}`. Reasons: `bad_job`, `arc_timeout`, `arc_unreachable`, `arc_http_<status>`, `arc_bad_json`.
- `/internal/summary/next` and `/internal/summary/result`: the same steps for draft feedback summaries (task 19.2, `docs/api/draft-summary-contract.md`). Each loop polls grading, then summaries, and sleeps only when neither had work.

ARC is called once per job with a 180 s wait; retries are the API's decision. The one exception is a 429 (ARC's per-user concurrency limit): the worker waits 60 s and tries once more, then reports `arc_http_429`. One replica calling ARC one job at a time keeps a whole class within that limit (task 19.1). The API's job lease must be longer than 180 s. A result is re-posted up to 3 times on network or 5xx errors, never on a 4xx.

## Configuration

| Variable | Required | Notes |
|---|---|---|
| `VIVA_API_URL` | yes | API base URL |
| `GRADING_WORKER_SECRET` | yes | from a Kubernetes Secret |
| `ARC_API_KEY` | yes | from a Kubernetes Secret in namespace `viva-rdesai`; never in the image |
| `ARC_API_BASE_URL` | no | default `https://llm-api.arc.vt.edu/api/v1`; must be `https` |
| `POLL_SECONDS` | no | default 30 |

Logs carry the job ID, reason code, HTTP status and elapsed time only: never the key, secret, request (transcript text) or ARC's reply.

## Test

```bash
cd services/grader && uv run pytest -q
```

CI does not run these tests (the same is true for `services/transcriber`).

## Deploy (CS Launch, namespace `viva-rdesai`)

`.github/workflows/grader-image.yml` builds `ghcr.io/ulrixon/viva-grader` on pushes to `main` that touch `services/grader/**`. The Deployment is in `deploy/k8s/grader-worker`.

One-time secrets. The same `GRADING_WORKER_SECRET` goes to the API Worker and the pod, and these commands never print a value:

```bash
S=$(openssl rand -hex 32)
printf %s "$S" | npx wrangler secret put GRADING_WORKER_SECRET --name viva-dev-api
printf "ARC API key: "; read -rs ARC; echo
kubectl -n viva-rdesai create secret generic grader-worker \
  --from-literal=GRADING_WORKER_SECRET="$S" --from-literal=ARC_API_KEY="$ARC"
unset S ARC
```

Roll out and check:

```bash
kubectl -n viva-rdesai apply -k deploy/k8s/grader-worker
kubectl -n viva-rdesai rollout status deploy/grader-worker
kubectl -n viva-rdesai logs deploy/grader-worker --tail=50
```

A new image under the `latest` tag needs `kubectl -n viva-rdesai rollout restart deploy/grader-worker`.
