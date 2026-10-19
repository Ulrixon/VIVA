"""Exam settings operations: map each call to its RPC and validate the reply.

Permission checks and atomic saves live in the reviewed SQL functions; the
actor ID comes only from the verified auth dependency.
"""

from datetime import datetime
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import TypeAdapter, ValidationError

from core.auth import CurrentUser
from repositories.exam_settings import ExamSettingsRepository, exam_settings_repository
from schemas.exam_settings import GraderOption, SettingsSnapshot, SettingsUpdate, VisibleExam


def timestamp(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def checked(data, schema):
    try:
        return TypeAdapter(schema).validate_python(data)
    except ValidationError:
        raise HTTPException(503, "Unexpected exam settings service response") from None


class ExamSettingsService:
    def __init__(self, repository: ExamSettingsRepository):
        self.repository = repository

    async def read_settings(self, exam_id: str, user: CurrentUser) -> SettingsSnapshot:
        return checked(await self.repository.rpc("viva_exam_settings_read", {
            "p_exam_id": exam_id, "p_actor_id": user.id,
        }), SettingsSnapshot)

    async def save_settings(self, exam_id: str, body: SettingsUpdate, user: CurrentUser) -> SettingsSnapshot:
        return checked(await self.repository.rpc("viva_exam_settings_save", {
            "p_exam_id": exam_id, "p_actor_id": user.id,
            "p_due_at": timestamp(body.due_at), "p_is_published": body.is_published,
            "p_grader_ids": sorted(str(item) for item in body.grader_ids),
            "p_expected_updated_at": timestamp(body.expected_updated_at),
        }), SettingsSnapshot)

    async def list_graders(self, exam_id: str, user: CurrentUser) -> list[GraderOption]:
        return checked(await self.repository.rpc("viva_exam_graders_list", {
            "p_exam_id": exam_id, "p_actor_id": user.id,
        }), list[GraderOption])

    async def read_visible_exam(self, exam_id: str, user: CurrentUser) -> VisibleExam:
        return checked(await self.repository.rpc("viva_exam_read_visible", {
            "p_exam_id": exam_id, "p_actor_id": user.id,
        }), VisibleExam)

    async def list_visible_exams(self, course_id: str, user: CurrentUser) -> list[VisibleExam]:
        return checked(await self.repository.rpc("viva_exam_list_visible", {
            "p_course_id": course_id, "p_actor_id": user.id,
        }), list[VisibleExam])


def exam_settings_service(
    repository: Annotated[ExamSettingsRepository, Depends(exam_settings_repository)],
) -> ExamSettingsService:
    return ExamSettingsService(repository)
