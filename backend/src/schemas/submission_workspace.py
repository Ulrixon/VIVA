"""Read-only rubric and mapped transcript for an authorized submission grader."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StrictInt

from schemas.exams import CriterionOut, Id, TotalPointsText
from schemas.submissions import SubmissionStatus


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class WorkspaceRubric(Strict):
    total_points: TotalPointsText
    criteria: list[CriterionOut] = Field(max_length=20)


class WorkspaceSegment(Strict):
    segment_id: Id
    segment_no: StrictInt = Field(ge=1)
    start_ms: StrictInt = Field(ge=0, le=2147483647)
    end_ms: StrictInt = Field(ge=1, le=2147483647)
    raw_speaker: str = Field(min_length=1, max_length=10)
    speaker: Literal["student", "examiner", "unknown"]
    speaker_confidence: float | None = Field(ge=0, le=1)
    text: str = Field(min_length=1)


class WorkspaceTranscript(Strict):
    status: Literal["pending", "processing", "ready", "failed", "unavailable"]
    speakers_swapped: StrictBool
    attempts: StrictInt = Field(ge=0, le=2147483647)
    completed_at: AwareDatetime | None
    segments: list[WorkspaceSegment]


class SubmissionWorkspace(Strict):
    submission_id: Id
    exam_id: Id
    exam_title: str
    status: SubmissionStatus
    error_message: str | None
    rubric: WorkspaceRubric
    transcript: WorkspaceTranscript
