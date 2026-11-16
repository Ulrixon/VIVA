"""Task 11.5: supplemental grader-only rubric and submission-context read."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from schemas.submissions import ID_PATTERN
from schemas.submission_workspace import SubmissionWorkspace
from services.submission_workspace import SubmissionWorkspaceService, submission_workspace_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[SubmissionWorkspaceService, Depends(submission_workspace_service)]


@router.get("/SubmissionWorkspace", response_model=SubmissionWorkspace)
async def read_workspace(
    submission_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
    response: Response,
):
    response.headers["Cache-Control"] = "no-store"
    return await service.read(user, bigint(submission_id, "Submission ID"))
