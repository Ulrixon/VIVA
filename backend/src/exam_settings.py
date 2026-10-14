"""Proposed task-6.7 API for existing saved exams; not the Exam Builder CRUD API."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, TypeAdapter, ValidationError, field_validator

from auth import CurrentUser, current_user
from exam_settings_repository import ExamSettingsRepository, exam_settings_repository

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Repository = Annotated[ExamSettingsRepository, Depends(exam_settings_repository)]
ExamId = Annotated[str, Path(pattern=r"^[1-9][0-9]{0,18}$")]


def postgres_id(value: str) -> str:
    if int(value) > 9223372036854775807:
        raise HTTPException(422, "Exam or course ID exceeds PostgreSQL BIGINT")
    return value


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    due_at: AwareDatetime | None
    is_published: StrictBool
    grader_ids: list[UUID] = Field(max_length=100)
    expected_updated_at: AwareDatetime

    @field_validator("due_at", "expected_updated_at", mode="before")
    @classmethod
    def require_iso_timestamp(cls, value):
        if value is not None and not isinstance(value, str):
            raise ValueError("Use an ISO-8601 timestamp with a UTC offset")
        return value

    @field_validator("grader_ids", mode="before")
    @classmethod
    def require_uuid_strings(cls, value):
        if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
            raise ValueError("Use an array of grader UUID strings")
        return value

    @field_validator("grader_ids")
    @classmethod
    def unique_graders(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Grader assignments must be unique")
        return value


class SettingsSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exam_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    course_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    due_at: AwareDatetime | None
    is_published: StrictBool
    grader_ids: list[UUID]
    updated_at: AwareDatetime


class GraderOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    label: str
    course_role: str = Field(pattern=r"^(ta|instructor)$")


class VisibleExam(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exam_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    course_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    title: str
    instructions: str | None
    due_at: AwareDatetime | None
    is_published: StrictBool


def timestamp(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def checked(data, schema):
    try:
        return TypeAdapter(schema).validate_python(data)
    except ValidationError:
        raise HTTPException(503, "Unexpected exam settings service response") from None


@router.get("/exams/{exam_id}/settings", response_model=SettingsSnapshot)
async def read_settings(exam_id: ExamId, user: User, repository: Repository):
    return checked(await repository.rpc("viva_exam_settings_read", {
        "p_exam_id": postgres_id(exam_id), "p_actor_id": user.id,
    }), SettingsSnapshot)


@router.put("/exams/{exam_id}/settings", response_model=SettingsSnapshot)
async def save_settings(exam_id: ExamId, body: SettingsUpdate, user: User, repository: Repository):
    return checked(await repository.rpc("viva_exam_settings_save", {
        "p_exam_id": postgres_id(exam_id), "p_actor_id": user.id,
        "p_due_at": timestamp(body.due_at), "p_is_published": body.is_published,
        "p_grader_ids": sorted(str(item) for item in body.grader_ids),
        "p_expected_updated_at": timestamp(body.expected_updated_at),
    }), SettingsSnapshot)


@router.get("/exams/{exam_id}/graders", response_model=list[GraderOption])
async def list_graders(exam_id: ExamId, user: User, repository: Repository):
    return checked(await repository.rpc("viva_exam_graders_list", {
        "p_exam_id": postgres_id(exam_id), "p_actor_id": user.id,
    }), list[GraderOption])


@router.get("/exams/{exam_id}", response_model=VisibleExam)
async def read_visible_exam(exam_id: ExamId, user: User, repository: Repository):
    return checked(await repository.rpc("viva_exam_read_visible", {
        "p_exam_id": postgres_id(exam_id), "p_actor_id": user.id,
    }), VisibleExam)


@router.get("/exams", response_model=list[VisibleExam])
async def list_visible_exams(
    user: User, repository: Repository,
    course_id: Annotated[str, Query(pattern=r"^[1-9][0-9]{0,18}$")],
):
    return checked(await repository.rpc("viva_exam_list_visible", {
        "p_course_id": postgres_id(course_id), "p_actor_id": user.id,
    }), list[VisibleExam])
