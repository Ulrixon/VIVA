"""Self-hosted transcription: POST /transcribe takes a signed media URL and returns speaker utterances.

Callers (the VIVA backend) authenticate with a shared bearer token. Audio never leaves this service.
"""

import hmac
import os
import tempfile
import threading
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

from utterances import utterances_from

MODEL = os.environ.get("WHISPER_MODEL", "large-v3")
DEVICE = os.environ.get("DEVICE", "cpu")
MAX_BYTES = 550 * 1024 * 1024  # uploads are capped at 500 MiB (docs/api/upload-contract.md)

_models: dict = {}
_lock = threading.Lock()  # one job at a time keeps peak memory near the ~4 GB measured in task 10.6


class DownloadFailed(Exception):
    pass


class TranscribeRequest(BaseModel):
    audio_url: str


@asynccontextmanager
async def lifespan(_app):
    if not os.environ.get("TRANSCRIBER_TOKEN"):
        raise RuntimeError("TRANSCRIBER_TOKEN is not set")
    yield


app = FastAPI(lifespan=lifespan)


def download(url: str, dest) -> None:
    total = 0
    try:
        with httpx.stream("GET", url, timeout=300, follow_redirects=False) as response:
            response.raise_for_status()
            for chunk in response.iter_bytes():
                total += len(chunk)
                if total > MAX_BYTES:
                    raise DownloadFailed("Recording is larger than the upload limit")
                dest.write(chunk)
    except httpx.HTTPError as error:
        raise DownloadFailed("Recording download failed") from error
    dest.flush()


def run_whisperx(path: str) -> list[dict]:
    import whisperx
    from whisperx.diarize import DiarizationPipeline

    if not _models:
        compute = "int8" if DEVICE == "cpu" else "float16"
        # Assign only after all three load, so a failed load is retried on the next request.
        _models.update(
            asr=whisperx.load_model(MODEL, DEVICE, compute_type=compute, language="en"),
            align=whisperx.load_align_model(language_code="en", device=DEVICE),
            diarize=DiarizationPipeline(token=os.environ.get("HF_TOKEN"), device=DEVICE),
        )
    audio = whisperx.load_audio(path)
    result = _models["asr"].transcribe(audio, batch_size=4, language="en")
    align_model, align_meta = _models["align"]
    result = whisperx.align(result["segments"], align_model, align_meta, audio, DEVICE, return_char_alignments=False)
    result = whisperx.assign_word_speakers(_models["diarize"](audio, num_speakers=2), result)
    return result["segments"]


@app.get("/health")
async def health():  # async: stays responsive while transcriptions fill the threadpool
    return {"ok": True}


@app.post("/transcribe")
def transcribe(body: TranscribeRequest, authorization: str = Header(default="")):
    expected = f"Bearer {os.environ.get('TRANSCRIBER_TOKEN', '')}"
    if not hmac.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(401, "Invalid token")
    if not body.audio_url.startswith("https://"):
        raise HTTPException(422, "audio_url must be HTTPS")
    # Busy: refuse before downloading, so waiting requests don't each hold a 550 MiB file and a thread.
    if not _lock.acquire(blocking=False):
        raise HTTPException(503, "Transcriber is busy", headers={"Retry-After": "60"})
    try:
        with tempfile.NamedTemporaryFile(suffix=".media") as media:
            try:
                download(body.audio_url, media)
            except DownloadFailed:
                raise HTTPException(502, "Recording download failed") from None
            segments = run_whisperx(media.name)
    finally:
        _lock.release()
    return {"model": MODEL, "utterances": utterances_from(segments, 0)}
