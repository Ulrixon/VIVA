"""Self-hosted grading worker: polls the VIVA API for a grading or draft summary job, sends it to ARC once, posts the reply.

Runs on CS Launch with no ingress, because ARC answers only on the VT network
(spec docs/superpowers/specs/2026-11-18-arc-grading-worker-design.md). The API builds the
request and checks the reply; this worker only adds the ARC key. It never logs the key,
the request (transcript text) or ARC's reply.
"""

import argparse
import json
import os
import logging
import re
import sys
import time

import httpx

ARC_MODEL = "gpt-oss-120b"  # the only model the API's prompt targets (backend/src/llm/grading.py)
MAX_BODY_CHARS = 300_000  # the API caps the prompt at 200,000 characters; this bounds the whole body
ARC_TIMEOUT = httpx.Timeout(180, connect=10)  # a live call took ~52 s; the API's lease must be longer

# ARC refuses calls past its per-user concurrency limit with 429. One wait-and-retry fits the API's
# 600 s lease (180 + 60 + 180 s, plus posting); a second 429 fails the job as arc_http_429.
RATE_LIMIT_WAIT = 60
# Preliminary grading (task 13.2) and draft summaries (task 19.2): the same API secret and ARC model.
KINDS = ("grading", "summary")
RESULT_TRIES = 3  # the API ignores a replayed result, so re-posting is safe

log = logging.getLogger("grading-worker")
logging.getLogger("httpx").setLevel(logging.WARNING)  # keep request lines out of the job log


def valid_job_id(job_id: object) -> bool:
    return isinstance(job_id, str) and re.fullmatch(r"[0-9]+", job_id) is not None  # isdigit() accepts "١٢"


def valid_request(request: object) -> bool:
    """Only the grading request the API builds: the right model and a bounded size. The worker
    holds a personal ARC key, so it must not run whatever body it is handed."""
    if not isinstance(request, dict) or request.get("model") != ARC_MODEL:
        return False
    try:  # serialize as httpx sends it, so NaN is refused here instead of crashing the post
        return len(json.dumps(request, ensure_ascii=False, allow_nan=False)) <= MAX_BODY_CHARS
    except (ValueError, TypeError, RecursionError):
        return False


def grade(client: httpx.Client, arc_url: str, arc_key: str, job_id: str, request: object) -> dict:
    """Call ARC and return the /result body: ARC's reply, or a reason code. Retries only a 429, once
    (ARC is busy, not broken). Other failures are not retried: a timeout already took 180 s, and
    retries are the API's decision (attempts and lease)."""
    if not valid_request(request):
        return {"job_id": job_id, "error": "bad_job"}
    for attempt in range(2):
        try:
            reply = client.post(arc_url, headers={"Authorization": f"Bearer {arc_key}"}, json=request, timeout=ARC_TIMEOUT)
        except httpx.TimeoutException:
            return {"job_id": job_id, "error": "arc_timeout"}
        except httpx.HTTPError:
            return {"job_id": job_id, "error": "arc_unreachable"}
        if reply.status_code != 429 or attempt:
            break
        time.sleep(RATE_LIMIT_WAIT)
    if reply.status_code != 200:
        return {"job_id": job_id, "error": f"arc_http_{reply.status_code}"}
    try:
        response = reply.json()
    except ValueError:
        response = None
    if not isinstance(response, dict):
        return {"job_id": job_id, "error": "arc_bad_json"}
    return {"job_id": job_id, "response": response}


def post_result(client: httpx.Client, base: str, headers: dict, body: dict) -> bool:
    """Post the outcome, retrying network and server errors. A 4xx means the API refused it
    (job gone or no longer running), so re-posting cannot help."""
    for attempt in range(1, RESULT_TRIES + 1):
        try:
            reply = client.post(f"{base}/result", headers=headers, json=body, timeout=60)
        except httpx.HTTPError as error:
            log.warning("result for job %s failed: %s", body["job_id"], type(error).__name__)
        else:
            if reply.status_code == 200:
                return True
            log.warning("result for job %s rejected: HTTP %s", body["job_id"], reply.status_code)
            if reply.status_code < 500:
                return False
        if attempt < RESULT_TRIES:
            time.sleep(5 * attempt)
    return False


def poll_once(client: httpx.Client, api_url: str, secret: str, arc_url: str, arc_key: str, kind: str = "grading") -> bool:
    """Run at most one job. True only when ARC's reply was stored, so main sleeps after any failure:
    a systemic fault (VPN loss, revoked key, ARC full) must not fail every queued job in seconds."""
    headers = {"Authorization": f"Bearer {secret}"}
    base = api_url.rstrip("/") + f"/internal/{kind}"
    try:
        reply = client.post(f"{base}/next", headers=headers, timeout=30)
    except httpx.HTTPError as error:
        log.warning("next failed: %s", type(error).__name__)
        return False
    if reply.status_code == 204:
        return False
    try:
        job = reply.json() if reply.status_code == 200 else None
        job_id, request = job["job_id"], job["request"]
    except (ValueError, KeyError, TypeError, RecursionError):
        log.warning("next returned an unusable reply: HTTP %s", reply.status_code)
        return False
    if not valid_job_id(job_id):
        log.warning("next returned an unusable job id")
        return False
    start = time.monotonic()
    body = grade(client, arc_url, arc_key, job_id, request)
    log.info("%s job %s: %s in %.0fs", kind, job_id, body.get("error", "ok"), time.monotonic() - start)
    return post_result(client, base, headers, body) and "response" in body


def main(argv: list[str] | None = None) -> int:
    argparse.ArgumentParser(description=__doc__.splitlines()[0]).parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    env = {name: os.environ.get(name, "") for name in ("VIVA_API_URL", "GRADING_WORKER_SECRET", "ARC_API_KEY")}
    for name, value in env.items():
        if not value:
            sys.exit(f"{name} is not set")
    arc_base = os.environ.get("ARC_API_BASE_URL") or "https://llm-api.arc.vt.edu/api/v1"
    if not arc_base.startswith("https://"):
        sys.exit("ARC_API_BASE_URL must use https")  # the key travels in a header
    arc_url = arc_base.rstrip("/") + "/chat/completions"
    poll_seconds = float(os.environ.get("POLL_SECONDS", "30"))
    with httpx.Client() as client:
        while True:
            # A list, not any(): both queues get a turn every loop.
            ran = [poll_once(client, env["VIVA_API_URL"], env["GRADING_WORKER_SECRET"], arc_url, env["ARC_API_KEY"], kind)
                   for kind in KINDS]
            if not any(ran):
                time.sleep(poll_seconds)


if __name__ == "__main__":
    sys.exit(main())
