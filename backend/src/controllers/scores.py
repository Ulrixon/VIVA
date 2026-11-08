"""Task 12.1: POST /SubmitScore (contract docs/api/submit-score-contract.md).

Any signed-in account may call; the SQL function allows a course
instructor or an assigned TA (whose account role is student), and applies
the main-grader rule.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from controllers.exams import read_body
from core.auth import CurrentUser, current_user
from schemas.scores import Score, ScoreRequest
from services.scores import ScoresService, scores_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[ScoresService, Depends(scores_service)]


@router.post("/SubmitScore", response_model=Score)
async def submit_score(request: Request, user: User, service: Service, response: Response):
    # The token is checked (User) before the body is read.
    body = await read_body(request, ScoreRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.submit(user, body)
