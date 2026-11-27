"""Task 11.1: GET /ClassSubmissions and GET /IndividualSubmission.

Contract: docs/api/submissions-contract.md. Any signed-in account may call;
the SQL functions decide by course role (instructor, exam-grader TA, or the
owning student), so TAs, whose account role is student, can reach them.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from core.auth import CurrentUser, current_user
from schemas.submissions import ID_PATTERN, ClassSubmissions, IndividualSubmission
from services.submissions import MAX_CURSOR_LENGTH, SubmissionsService, submissions_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[SubmissionsService, Depends(submissions_service)]


def bigint(value: str, name: str) -> str:
    if int(value) > 9223372036854775807:
        raise HTTPException(422, f"{name} exceeds PostgreSQL BIGINT")
    return value


@router.get("/ClassSubmissions", response_model=ClassSubmissions)
async def list_class_submissions(
    exam_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
    cursor: Annotated[str | None, Query(min_length=1, max_length=MAX_CURSOR_LENGTH)] = None,
):
    # Roster and submission data: never cache it in a browser or shared proxy.
    response.headers["Cache-Control"] = "no-store"
    return await service.list_class(user, bigint(exam_id, "Exam ID"), limit, cursor)


@router.get("/IndividualSubmission", response_model=IndividualSubmission, response_model_exclude_unset=True)
async def read_submission(
    submission_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
    response: Response,
):
    # The reply carries signed view links: treat it as a secret.
    response.headers["Cache-Control"] = "no-store"
    return await service.read(user, bigint(submission_id, "Submission ID"))
