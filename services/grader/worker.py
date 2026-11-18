"""Self-hosted grading worker: polls the VIVA API for a grading job, sends it to ARC once, posts the reply.

Runs on CS Launch with no ingress, because ARC answers only on the VT network
(spec docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md). The API builds the
request and checks the reply; this worker only adds the ARC key. It never logs the key,
the request (transcript text) or ARC's reply.
"""

import json
import logging
import re

import httpx

ARC_MODEL = "gpt-oss-120b"  # the only model the API's prompt targets (backend/src/llm/grading.py)
MAX_BODY_CHARS = 300_000  # the API caps the prompt at 200,000 characters; this bounds the whole body
ARC_TIMEOUT = httpx.Timeout(180, connect=10)  # a live call took ~52 s; the API's lease must be longer

log = logging.getLogger("grading-worker")


def valid_job_id(job_id: object) -> bool:
    return isinstance(job_id, str) and re.fullmatch(r"[0-9]+", job_id) is not None  # isdigit() accepts "١٢"


def valid_request(request: object) -> bool:
    """Only the grading request the API builds: the right model and a bounded size. The worker
    holds a personal ARC key, so it must not run whatever body it is handed."""
    return (isinstance(request, dict) and request.get("model") == ARC_MODEL
            and len(json.dumps(request)) <= MAX_BODY_CHARS)


def grade(client: httpx.Client, arc_url: str, arc_key: str, job_id: str, request: object) -> dict:
    """Call ARC once and return the /result body: ARC's reply, or a reason code. Never retries:
    a timeout already took 180 s, and retries are the API's decision (attempts and lease)."""
    if not valid_request(request):
        return {"job_id": job_id, "error": "bad_job"}
    try:
        reply = client.post(arc_url, headers={"Authorization": f"Bearer {arc_key}"}, json=request, timeout=ARC_TIMEOUT)
    except httpx.TimeoutException:
        return {"job_id": job_id, "error": "arc_timeout"}
    except httpx.HTTPError:
        return {"job_id": job_id, "error": "arc_unreachable"}
    if reply.status_code != 200:
        return {"job_id": job_id, "error": f"arc_http_{reply.status_code}"}
    try:
        response = reply.json()
    except ValueError:
        response = None
    if not isinstance(response, dict):
        return {"job_id": job_id, "error": "arc_bad_json"}
    return {"job_id": job_id, "response": response}
