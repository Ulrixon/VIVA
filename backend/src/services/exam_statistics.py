"""Exam statistics (task 17.2): check the database reply and pass it on unchanged.

The SQL function (schema section 34) decides who may read it and computes every
number; the dashboard (task 17.3) checks that the totals add up.
"""

from typing import Annotated, Any

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.exam_statistics import ExamStatisticsRepository, exam_statistics_repository
from schemas.exam_statistics import ExamStatisticsReply


class ExamStatisticsService:
    def __init__(self, repository: ExamStatisticsRepository):
        self.repository = repository

    async def read(self, user: CurrentUser, exam_id: str) -> Any:
        reply = await self.repository.read(user.id, exam_id)
        try:
            if ExamStatisticsReply.model_validate(reply).exam_id != exam_id:
                raise ValueError
        except (ValidationError, ValueError):
            raise HTTPException(503, "Unexpected exam statistics response") from None
        return reply


def exam_statistics_service(
    repository: Annotated[ExamStatisticsRepository, Depends(exam_statistics_repository)],
) -> ExamStatisticsService:
    return ExamStatisticsService(repository)
