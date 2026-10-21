"""Exam creation, update and read for editing: call the SQL function and check the reply."""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from repositories.exams import ExamsRepository, exams_repository
from schemas.exams import ExamCreate, ExamContent, ExamUpdate


class ExamsService:
    def __init__(self, repository: ExamsRepository):
        self.repository = repository

    async def create(self, body: ExamCreate, user: CurrentUser) -> ExamContent:
        result = await self.repository.create(user.id, body.rpc_payload())
        try:
            created = ExamContent.model_validate(result)
        except ValidationError:
            # The insert committed; the client must reload, not retry.
            raise HTTPException(503, "Unexpected exam service response") from None
        if (
            created.course_id != body.course_id
            or created.title != body.title
            or len(created.questions) != len(body.questions)
            or len(created.rubric) != len(body.rubric)
        ):
            raise HTTPException(503, "Unexpected exam service response")
        return created

    async def update(self, body: ExamUpdate, user: CurrentUser) -> ExamContent:
        result = await self.repository.update(
            user.id, body.exam_id, body.expected_updated_at.isoformat(), body.rpc_changes(),
        )
        try:
            updated = ExamContent.model_validate(result)
        except ValidationError:
            # The update committed; the client must reload, not retry.
            raise HTTPException(503, "Unexpected exam service response") from None
        if (
            updated.exam_id != body.exam_id
            or (body.title is not None and updated.title != body.title)
            or (body.questions is not None and len(updated.questions) != len(body.questions))
            or (body.rubric is not None and len(updated.rubric) != len(body.rubric))
        ):
            raise HTTPException(503, "Unexpected exam service response")
        return updated

    async def read_content(self, exam_id: str, user: CurrentUser) -> ExamContent:
        try:
            content = ExamContent.model_validate(await self.repository.read_content(user.id, exam_id))
        except ValidationError:
            raise HTTPException(503, "Unexpected exam service response") from None
        if content.exam_id != exam_id:
            raise HTTPException(503, "Unexpected exam service response")
        return content


def exams_service(
    repository: Annotated[ExamsRepository, Depends(exams_repository)],
) -> ExamsService:
    return ExamsService(repository)
