"""Grade approval: call the section 28 functions and check their replies.

The SQL functions decide who may approve and when grades are complete.
This layer only refuses replies that do not fit what was asked for.
"""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.grade_approval import GradeApprovalRepository, grade_approval_repository
from schemas.grade_approval import GradeApproval


def checked(reply: object, exam_id: str) -> GradeApproval:
    unexpected = HTTPException(503, "Unexpected grade approval response")
    try:
        state = GradeApproval.model_validate(reply)
    except ValidationError:
        raise unexpected from None
    ids = [item.submission_id for item in state.submissions]
    if state.exam_id != exam_id or len(set(ids)) != len(ids):
        raise unexpected
    for item in state.submissions:
        complete = state.criteria_count > 0 and item.score is not None and item.scored == state.criteria_count
        if item.scored > state.criteria_count or item.complete != complete:
            raise unexpected
    return state


class GradeApprovalService:
    def __init__(self, repository: GradeApprovalRepository):
        self.repository = repository

    async def read(self, user: CurrentUser, exam_id: str) -> GradeApproval:
        return checked(await self.repository.read(user.id, exam_id), exam_id)

    async def approve(self, user: CurrentUser, exam_id: str) -> GradeApproval:
        state = checked(await self.repository.approve(user.id, exam_id), exam_id)
        # A successful approval lists only complete, approved submissions.
        if state.approval is None or not state.submissions or any(
            item.status != "approved" or not item.complete for item in state.submissions
        ):
            raise HTTPException(503, "Unexpected grade approval response")
        return state


def grade_approval_service(
    repository: Annotated[GradeApprovalRepository, Depends(grade_approval_repository)],
) -> GradeApprovalService:
    return GradeApprovalService(repository)
