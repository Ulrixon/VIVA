"""Task 10.5: POST /SwapSpeakers, a grader's fix for reversed Examiner and Student labels,
and GET /Transcript, the numbered segments the review page shows (task 10.3 demo).

Any signed-in account may call; the SQL functions decide. A swap is allowed
for whoever may score the submission (course instructor, or an assigned TA,
whose account role is student); a read also for the student who owns it.
The swap's reply is the speaker mapping, so the same call with the current
state also serves as a read after a reload.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from controllers.exams import read_body
from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from schemas.speakers import SpeakerMapping, SwapRequest, Transcript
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


@router.get("/Transcript", response_model=Transcript)
async def read_transcript(
    submission_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
    response: Response,
):
    # A student's spoken answers: never cache them in a browser or shared proxy.
    response.headers["Cache-Control"] = "no-store"
    return await service.read(user, bigint(submission_id, "Submission ID"))
