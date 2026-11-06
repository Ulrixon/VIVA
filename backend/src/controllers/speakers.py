"""Task 10.5: POST /SwapSpeakers, a grader's fix for reversed Examiner and Student labels.

Any signed-in account may call; the SQL function allows whoever may score
the submission (course instructor, or an assigned TA, whose account role is
student). The reply is the speaker mapping, so the same call with the
current state also serves as a read after a reload.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from controllers.exams import read_body
from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from schemas.speakers import SpeakerMapping, SwapRequest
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
