"""Self-hosted transcription worker: polls the VIVA API for a recording, runs WhisperX, posts utterances.

Runs on CS Launch with no ingress (spec docs/superpowers/specs/2026-11-05-whisperx-worker-design.md).
It holds only TRANSCRIPTION_WORKER_SECRET; the API validates and stores the result. Signed recording
URLs are credentials, so they are never logged.
"""

import argparse
import json
import logging
import os
import sys
import tempfile
import time

import httpx

from question_video import assemble
from utterances import utterances_from

MODEL = os.environ.get("WHISPER_MODEL", "large-v3")
DEVICE = os.environ.get("DEVICE", "cpu")
MAX_BYTES = 550 * 1024 * 1024  # uploads are capped at 500 MiB (docs/api/upload-contract.md)

RESULT_TRIES = 3  # the save RPC replaces on replay, so re-posting a result is safe

log = logging.getLogger("whisper-worker")
# httpx logs every request URL at INFO; a signed recording URL is a credential.
logging.getLogger("httpx").setLevel(logging.WARNING)
_models: dict = {}


class DownloadFailed(Exception):
    pass


def download(url: str, dest, max_bytes: int | None = None, *, missing_ok=False) -> bool:
    total = 0
    if max_bytes is None:
        max_bytes = MAX_BYTES
    try:
        with httpx.stream("GET", url, timeout=300, follow_redirects=False) as response:
            if missing_ok and response.status_code == 404:
                return False
            response.raise_for_status()
            for chunk in response.iter_bytes():
                total += len(chunk)
                if total > max_bytes:
                    raise DownloadFailed("Recording is larger than the upload limit")
                dest.write(chunk)
    except httpx.HTTPError as error:
        raise DownloadFailed("Recording download failed") from error
    dest.flush()
    return True


def diarize_model() -> str | None:
    """The speaker model folder baked into the image, or None to download it from Hugging Face."""
    path = os.environ.get("DIARIZE_MODEL_DIR", "/opt/pyannote/speaker-diarization-community-1")
    return path if os.path.isdir(path) else None


def load_models() -> None:
    import whisperx
    from whisperx.diarize import DiarizationPipeline

    if not _models:
        compute = "int8" if DEVICE == "cpu" else "float16"
        # Assign only after all three load, so a failed load is retried on the next call.
        _models.update(
            # torch reads OMP_NUM_THREADS itself; faster-whisper ignores it and defaults to 4.
            asr=whisperx.load_model(MODEL, DEVICE, compute_type=compute, language="en",
                                    threads=int(os.environ.get("OMP_NUM_THREADS", "4"))),
            align=whisperx.load_align_model(language_code="en", device=DEVICE),
            diarize=DiarizationPipeline(model_name=diarize_model(), token=os.environ.get("HF_TOKEN"), device=DEVICE),
        )


def run_whisperx(path: str) -> list[dict]:
    import whisperx

    load_models()
    audio = whisperx.load_audio(path)
    start = time.monotonic()
    result = _models["asr"].transcribe(audio, batch_size=4, language="en")
    asr_done = time.monotonic()
    align_model, align_meta = _models["align"]
    result = whisperx.align(result["segments"], align_model, align_meta, audio, DEVICE, return_char_alignments=False)
    align_done = time.monotonic()
    result = whisperx.assign_word_speakers(_models["diarize"](audio, num_speakers=2), result)
    log.info("audio %.0fs: asr %.0fs, align %.0fs, diarize %.0fs", len(audio) / 16000,  # load_audio is 16 kHz
             asr_done - start, align_done - asr_done, time.monotonic() - align_done)
    return result["segments"]


def report_failure(client: httpx.Client, base: str, headers: dict, submission_id: str, error: Exception) -> None:
    """Tell the API the attempt failed, so it is retried now (or ends in 'error' after 3) instead of
    waiting for the claim's lease to run out. Best effort: if this post fails, the lease still recovers."""
    reason = "download_failed" if isinstance(error, DownloadFailed) else "transcriber_failed"
    try:
        reply = client.post(f"{base}/failure", headers=headers, json={"submission_id": submission_id, "reason": reason}, timeout=30)
    except httpx.HTTPError as post_error:
        log.warning("failure report for submission %s failed: %s", submission_id, type(post_error).__name__)
        return
    if reply.status_code != 200:
        log.warning("failure report for submission %s rejected: HTTP %s", submission_id, reply.status_code)


def poll_once(client: httpx.Client, api_url: str, secret: str) -> bool:
    """Run at most one job. True only when a transcript was stored, so main sleeps after any failure
    and a systemic fault (bad signer, save outage) cannot burn every queued recording's attempts."""
    headers = {"Authorization": f"Bearer {secret}"}
    base = api_url.rstrip("/") + "/internal/transcription"
    try:
        reply = client.post(f"{base}/next", headers=headers, timeout=30)
    except httpx.HTTPError as error:
        log.warning("next failed: %s", type(error).__name__)
        return False
    if reply.status_code == 204:
        return False
    try:
        job = reply.json() if reply.status_code == 200 else None
        submission_id = job["submission_id"]
        question_job = "question_urls" in job
        if question_job:
            urls = job["question_urls"]
            if (not isinstance(urls, list) or not 1 <= len(urls) <= 1000 or not all(isinstance(u, str) for u in urls)
                    or not all(isinstance(job.get(k), str) for k in ("assembly_put_url", "assembled_url"))):
                raise TypeError
        if not isinstance(submission_id, str) or (not question_job and not isinstance(job.get("audio_url"), str)):
            raise TypeError
    except (ValueError, KeyError, TypeError):
        log.warning("next returned an unusable reply: HTTP %s", reply.status_code)
        return False
    try:
        with tempfile.NamedTemporaryFile(suffix=".mp4" if question_job else ".media") as media:
            if question_job:
                assemble(job, media, download, 500 * 1024 * 1024)
            else:
                download(job["audio_url"], media)
            segments = run_whisperx(media.name)
    except Exception as error:  # one bad recording must not stop the worker; the claim already counted
        # Name the cause (HTTP status or error type), never its text: httpx messages contain the signed URL.
        cause = error.__cause__
        detail = f"HTTP {cause.response.status_code}" if isinstance(cause, httpx.HTTPStatusError) else type(cause).__name__
        log.warning("submission %s failed: %s%s", submission_id, type(error).__name__, f" ({detail})" if cause else "")
        report_failure(client, base, headers, submission_id, error)
        return False
    body = {"submission_id": submission_id, "model": MODEL, "utterances": utterances_from(segments, 0)}
    for attempt in range(1, RESULT_TRIES + 1):
        try:
            reply = client.post(f"{base}/result", headers=headers, json=body, timeout=60)
        except httpx.HTTPError as error:
            log.warning("result for submission %s failed: %s", submission_id, type(error).__name__)
        else:
            if reply.status_code == 200:
                log.info("submission %s stored", submission_id)
                return True
            log.warning("result for submission %s rejected: HTTP %s", submission_id, reply.status_code)
            if reply.status_code < 500:
                return False  # the API refused this transcript; re-posting cannot help
        if attempt < RESULT_TRIES:
            time.sleep(5 * attempt)
    return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--file", help="transcribe one local file and print utterances JSON; no API calls")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    if args.file:
        print(json.dumps({"model": MODEL, "utterances": utterances_from(run_whisperx(args.file), 0)}))
        return 0
    api_url, secret = os.environ.get("VIVA_API_URL", ""), os.environ.get("TRANSCRIPTION_WORKER_SECRET", "")
    for name, value in (("VIVA_API_URL", api_url), ("TRANSCRIPTION_WORKER_SECRET", secret)):
        if not value:
            sys.exit(f"{name} is not set")
    poll_seconds = float(os.environ.get("POLL_SECONDS", "30"))
    # Load before claiming anything: a model or Hugging Face outage must crash the pod (and be
    # restarted), not use up every queued recording's attempts.
    load_models()
    with httpx.Client() as client:
        while True:
            if not poll_once(client, api_url, secret):
                time.sleep(poll_seconds)


if __name__ == "__main__":
    sys.exit(main())
