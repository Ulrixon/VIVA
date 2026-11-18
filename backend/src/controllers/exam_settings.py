"""Proposed task-6.7 API for existing saved exams; not the Exam Builder CRUD API."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request

from controllers.body import read_body
from core.auth import CurrentUser, current_user
from schemas.exam_settings import GraderOption, SettingsSnapshot, SettingsUpdate, VisibleExam
from services.exam_settings import ExamSettingsService, exam_settings_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[ExamSettingsService, Depends(exam_settings_service)]
ExamId = Annotated[str, Path(pattern=r"^[1-9][0-9]{0,18}$")]


def postgres_id(value: str) -> str:
    if int(value) > 9223372036854775807:
        raise HTTPException(422, "Exam or course ID exceeds PostgreSQL BIGINT")
    return value


@router.get("/exams/{exam_id}/settings", response_model=SettingsSnapshot)
async def read_settings(exam_id: ExamId, user: User, service: Service):
    return await service.read_settings(postgres_id(exam_id), user)


@router.put("/exams/{exam_id}/settings", response_model=SettingsSnapshot)
async def save_settings(exam_id: ExamId, user: User, service: Service, request: Request):
    body = await read_body(request, SettingsUpdate)
    return await service.save_settings(postgres_id(exam_id), body, user)


@router.get("/exams/{exam_id}/graders", response_model=list[GraderOption])
async def list_graders(exam_id: ExamId, user: User, service: Service):
    return await service.list_graders(postgres_id(exam_id), user)


@router.get("/exams/{exam_id}", response_model=VisibleExam)
async def read_visible_exam(exam_id: ExamId, user: User, service: Service):
    return await service.read_visible_exam(postgres_id(exam_id), user)


@router.get("/exams", response_model=list[VisibleExam])
async def list_visible_exams(
    user: User, service: Service,
    course_id: Annotated[str, Query(pattern=r"^[1-9][0-9]{0,18}$")],
):
    return await service.list_visible_exams(postgres_id(course_id), user)
