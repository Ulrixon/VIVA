"""Task 16.1: GET /Feedback, a student's own approved scores and comments.

Contract: docs/api/feedback-contract.md. Any signed-in account may call;
the SQL function allows only the owning student (docs/Roles and
Permissions.pdf §4.4), so the account-role check would add nothing.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from schemas.feedback import ApprovedFeedback, PendingFeedback
from schemas.submissions import ID_PATTERN
from services.feedback import FeedbackService, feedback_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[FeedbackService, Depends(feedback_service)]


@router.get("/Feedback", response_model=PendingFeedback | ApprovedFeedback)
async def read_feedback(
    submission_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
    response: Response,
):
    # Grades and a signed view link: never cache them.
    response.headers["Cache-Control"] = "no-store"
    return await service.read(user, bigint(submission_id, "Submission ID"))
