"""Read-only rubric and submission context for an authorized grader."""

from pydantic import BaseModel, ConfigDict, Field

from schemas.exams import CriterionOut, Id, TotalPointsText
from schemas.submissions import SubmissionStatus


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class WorkspaceRubric(Strict):
    total_points: TotalPointsText
    criteria: list[CriterionOut] = Field(max_length=20)


class SubmissionWorkspace(Strict):
    submission_id: Id
    exam_id: Id
    exam_title: str
    status: SubmissionStatus
    error_message: str | None
    rubric: WorkspaceRubric
