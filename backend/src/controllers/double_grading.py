"""Task 20.2: GET /DoubleGrading, every grader's scores for one submission.

Contract: docs/api/double-grading-contract.md. Any account role reaches the
SQL function, which allows course instructors and the submission's own TA
graders, and keeps grading blind until every grader has finished.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from schemas.double_grading import DoubleGrading
from schemas.submissions import ID_PATTERN
from services.double_grading import DoubleGradingService, double_grading_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[DoubleGradingService, Depends(double_grading_service)]


@router.get("/DoubleGrading", response_model=DoubleGrading)
async def read_double_grading(submission_id: Annotated[str, Query(pattern=ID_PATTERN)], user: User, service: Service,
                              response: Response):
    response.headers["Cache-Control"] = "no-store"  # grades and grader comments
    return await service.read(user, bigint(submission_id, "Submission ID"))
