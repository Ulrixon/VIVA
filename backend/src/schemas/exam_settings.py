"""Request and response models for the task-6.7 exam settings API."""

from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, field_validator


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
