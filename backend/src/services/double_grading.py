"""Double grading reads: call the section 31 function and check its reply.

The SQL function decides who may read and what stays hidden. This layer
refuses replies that do not fit what was asked for, so a reply that would
show another grader's scores to a grader too early is never passed on.
"""

from decimal import Decimal
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.double_grading import DoubleGradingRepository, double_grading_repository
from schemas.double_grading import DoubleGrading


def checked(reply: object, user_id: str, submission_id: str) -> DoubleGrading:
    unexpected = HTTPException(503, "Unexpected double grading response")
    try:
        state = DoubleGrading.model_validate(reply)
    except ValidationError:
        raise unexpected from None
    maximum = {criterion.id: Decimal(criterion.max_points) for criterion in state.criteria}
    ids = [grader.grader_id for grader in state.graders]
    callers = [grader for grader in state.graders if grader.is_caller]
    if (state.submission_id != submission_id or len(maximum) != len(state.criteria) or len(set(ids)) != len(ids)
            or len(callers) > 1 or any(grader.grader_id != user_id for grader in callers)
            or sum(grader.role == "main" for grader in state.graders) > 1
            or state.complete and not (state.double_graded and all(grader.finished for grader in state.graders))):
        raise unexpected
    for grader in state.graders:
        # Only a grader caller is blind, only to others, and only before the submission is complete.
        if grader.hidden != (bool(callers) and not grader.is_caller and not state.complete):
            raise unexpected
        if grader.hidden:
            if grader.scores is not None or grader.intervals is not None:
                raise unexpected
            continue
        if grader.scores is None or grader.intervals is None:
            raise unexpected
        scored = [score.criterion_id for score in grader.scores]
        if len(set(scored)) != len(scored) or any(
            score.criterion_id not in maximum or Decimal(score.points) > maximum[score.criterion_id] for score in grader.scores
        ):
            raise unexpected
        if grader.finished != (bool(maximum) and set(scored) == set(maximum)):
            raise unexpected
        if any(interval.end_ms <= interval.start_ms for interval in grader.intervals):
            raise unexpected
    return state


class DoubleGradingService:
    def __init__(self, repository: DoubleGradingRepository):
        self.repository = repository

    async def read(self, user: CurrentUser, submission_id: str) -> DoubleGrading:
        return checked(await self.repository.read(user.id, submission_id), user.id, submission_id)


def double_grading_service(
    repository: Annotated[DoubleGradingRepository, Depends(double_grading_repository)],
) -> DoubleGradingService:
    return DoubleGradingService(repository)
