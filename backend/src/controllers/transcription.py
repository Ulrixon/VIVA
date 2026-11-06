"""Internal routes for the CS Launch WhisperX worker (spec 2026-11-05-whisperx-worker-design.md).

Guarded by the worker's shared secret only; user tokens never reach these routes.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from controllers.exams import read_body
from core.errors import CodedHTTPException
from core.worker_auth import require_worker
from repositories.transcripts import TranscriptSaveFailed, TranscriptsRepository
from storage.recordings import recordings_configured, signed_get_url
from transcripts.pipeline import TranscriptionFailed, store_transcript

URL_SECONDS = 900
SAVE_ERRORS = {
    "submission_not_found": (404, "Submission not found"),
    "submission_inactive": (409, "Submission is no longer active"),
}

router = APIRouter(prefix="/internal/transcription", dependencies=[Depends(require_worker)])


class TranscriptResult(BaseModel):
    submission_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    model: str = Field(min_length=1, max_length=60)
    utterances: list

    def cross_field_error(self) -> None:  # required by read_body
        return None


class TranscriptFailure(BaseModel):
    submission_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    # Codes only: worker or provider text is never stored.
    reason: Literal["download_failed", "transcriber_failed"]

    def cross_field_error(self) -> None:  # required by read_body
        return None


def transcripts_repository(request: Request) -> TranscriptsRepository:
    return TranscriptsRepository(request.scope.get("env"))


Repository = Annotated[TranscriptsRepository, Depends(transcripts_repository)]


def save_failed(error: TranscriptSaveFailed) -> CodedHTTPException:
    status, detail = SAVE_ERRORS.get(error.code, (503, "Transcript storage is unavailable"))
    code = error.code if error.code in SAVE_ERRORS else "transcript_save_unavailable"
    return CodedHTTPException(status, detail, code)


@router.post("/next")
async def next_job(request: Request, repository: Repository):
    env = request.scope.get("env")
    # Checked before claiming, so a storage outage does not use up one of the 3 attempts.
    if not recordings_configured(env):
        raise CodedHTTPException(503, "Recording storage is unavailable", "storage_unavailable")
    try:
        job = await repository.claim_next()
    except TranscriptSaveFailed as error:
        raise save_failed(error) from None
    if job is None:
        return Response(status_code=204)
    url = signed_get_url(env, job["video_r2_key"], URL_SECONDS)
    # The signed URL is a credential for its lifetime: never cache it.
    return JSONResponse({"submission_id": job["submission_id"], "audio_url": url}, headers={"Cache-Control": "no-store"})


@router.post("/result")
async def save_result(request: Request, repository: Repository):
    body = await read_body(request, TranscriptResult)
    try:
        count = await store_transcript(body.submission_id, body.model, body.utterances, save=repository.save)
    except TranscriptionFailed as failure:
        # The attempt counts (task 10.4). If recording it fails too, the claim's lease runs out and the
        # job is claimed again, so the 422 stands either way.
        try:
            await repository.fail(body.submission_id, failure.reason)
        except TranscriptSaveFailed:
            pass
        raise CodedHTTPException(422, "Transcript is empty or malformed", "bad_transcript") from None
    except TranscriptSaveFailed as error:
        raise save_failed(error) from None
    return {"segments": count}


@router.post("/failure")
async def report_failure(request: Request, repository: Repository):
    """The worker could not download or transcribe a claimed recording (task 10.4)."""
    body = await read_body(request, TranscriptFailure)
    try:
        return await repository.fail(body.submission_id, body.reason)
    except TranscriptSaveFailed as error:
        raise save_failed(error) from None
