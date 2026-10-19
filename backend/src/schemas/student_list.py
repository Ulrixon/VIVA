"""Request and response models for the roster API (tasks 7.3, 7.4)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ID_PATTERN = r"^[1-9][0-9]{0,18}$"


class RosterStudent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Normalized and checked in SQL so one 422 lists every invalid entry.
    email: str
    # Accepted and ignored (open decision in the contract).
    full_name: str | None = None
    sis_user_id: str | None = None


class StudentListUpload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exam_id: str = Field(pattern=ID_PATTERN)
    students: list[RosterStudent] = Field(min_length=1, max_length=1000)


class RosterEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str
    full_name: str | None
    status: Literal["active", "invited"]


class Roster(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exam_id: str = Field(pattern=ID_PATTERN)
    revision: str
    roster: list[RosterEntry]


class UploadResult(Roster):
    added: int = Field(ge=0)
    invited: int = Field(ge=0)
    skipped: int = Field(ge=0)
