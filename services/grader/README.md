# VIVA grading and feedback worker

This Python service polls the VIVA API for preliminary grading and draft feedback jobs. On CS Launch it sends one request at a time to VT ARC's `gpt-oss-120b` model. The API prepares the prompt, checks each response and saves the result. A grader decides which scores or comments to use. [Grading contract](../../docs/api/grading-jobs-contract.md) · [Draft summary contract](../../docs/api/draft-summary-contract.md)

## Test locally

From the repository root, use uv with Python 3.12 or 3.13:

```sh
cd services/grader
uv run --locked --group dev pytest -q
```

Tests use mocked HTTP and need neither ARC access nor API credentials. The image workflow builds the service without running this test suite.

## Run a worker

Use an environment with access to the VIVA API and the VT ARC network. Provide these environment variables, then run `uv run --locked python worker.py` from this directory. Starting a worker with the shared API URL claims real development jobs.

| Variable | Purpose |
| --- | --- |
| `VIVA_API_URL` | Base URL of the API that owns the job queues. |
| `GRADING_WORKER_SECRET` | Matching bearer secret for the worker and the API. |
| `ARC_API_KEY` | Key for VT ARC. Keep it in the worker's secret store. |
| `ARC_API_BASE_URL` | Optional HTTPS endpoint. Defaults to `https://llm-api.arc.vt.edu/api/v1`. |
| `POLL_SECONDS` | Idle delay in seconds. Defaults to 30. |

Each loop polls `POST /internal/grading/next` and `POST /internal/summary/next`. A 204 means the queue is empty. For a job, the worker checks the model and request-size limit, calls ARC, then returns its response or a reason code to the corresponding `/result` route. An ARC call has a 180-second timeout. A 429 triggers one retry after 60 seconds. A result post can be attempted up to three times after network or server errors. Logs identify jobs and failures without including prompts, replies or credentials.

For a draft summary, the grader first saves scores for all criteria. After the worker returns the summary and the API checks it, the grader can edit, accept or discard the draft in the workspace. The grade total is calculated by the API. [Summary review](../../docs/api/summary-review.md)

## Deploy to CS Launch

The [image workflow](../../.github/workflows/grader-image.yml) pushes `ghcr.io/ulrixon/viva-grader:sha-<commit>` for builds, and updates `latest` on `main`. It runs on matching changes to `main` or manual dispatch. Kubernetes rollout is a separate step.

The [deployment](../../deploy/k8s/grader-worker/) uses one replica, the `grader-worker` Kubernetes Secret with `GRADING_WORKER_SECRET` and `ARC_API_KEY`, and a service account able to pull the private image from GHCR. Configure the same worker secret on the API. From the repository root and the intended cluster context:

```sh
kubectl -n viva-rdesai apply -k deploy/k8s/grader-worker
kubectl -n viva-rdesai rollout status deployment/grader-worker
kubectl -n viva-rdesai logs deployment/grader-worker --tail=50
```

When only the image behind `latest` changes, run `kubectl -n viva-rdesai rollout restart deployment/grader-worker` and check rollout status again. A successful image push alone does not update a running pod. For a summary release, the API, section 37 of the database schema, and a worker that polls the summary routes all need to be in place.
