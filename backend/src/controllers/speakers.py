"""Read transcripts and save grader speaker corrections using the verified account.

The SQL functions authorize course instructors and assigned TAs to edit.
Owning students can read. /SwapSpeakers retains the recording-wide operation.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from controllers.body import read_body
from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from schemas.speakers import CorrectSpeakersRequest, SegmentCorrection, SpeakerMapping, SwapRequest, Transcript
from schemas.submissions import ID_PATTERN
from services.speakers import SpeakersService, speakers_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[SpeakersService, Depends(speakers_service)]


@router.post("/SwapSpeakers", response_model=SpeakerMapping)
async def swap_speakers(request: Request, user: User, service: Service, response: Response):
    # The token is checked (User) before the body is read.
    body = await read_body(request, SwapRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.swap(user, bigint(body.submission_id, "Submission ID"), body.speakers_swapped)


@router.post("/Transcript/Speakers", response_model=Transcript, response_model_exclude_none=True)
async def correct_speakers(request: Request, user: User, service: Service, response: Response):
    body = (await read_body(request, CorrectSpeakersRequest)).root
    submission_id = bigint(body.submission_id, "Submission ID")
    segment_id = bigint(body.segment_id, "Segment ID") if isinstance(body, SegmentCorrection) else None
    speaker = body.speaker if isinstance(body, SegmentCorrection) else "student"
    response.headers["Cache-Control"] = "no-store"
    return await service.correct(user, submission_id, body.expected_revision, body.scope, segment_id, speaker)


@router.get("/Transcript", response_model=Transcript, response_model_exclude_none=True)
async def read_transcript(
    submission_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
    response: Response,
    annotations: bool = False,
):
    # A student's spoken answers: never cache them in a browser or shared proxy.
    response.headers["Cache-Control"] = "no-store"
    return await service.read(user, bigint(submission_id, "Submission ID"), annotations)
