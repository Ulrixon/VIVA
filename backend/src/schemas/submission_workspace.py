"""Read-only rubric and submission context for an authorized grader."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from schemas.exams import CriterionOut, Id, PointsText, TotalPointsText
from schemas.submissions import SubmissionStatus


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class WorkspaceRubric(Strict):
    total_points: TotalPointsText
    criteria: list[CriterionOut] = Field(max_length=20)


class MyScore(Strict):
    """Task 12.3: the caller's own saved score for one criterion (never another grader's; task 20.2 blind grading)."""
    criterion_id: Id
    points: PointsText
    decision: Literal["accepted", "overridden", "annotated"]
    comment: str | None
    ai_suggestion_id: Id | None
    updated_at: str


class AiSuggestion(Strict):
    """Task 12.3: the newest supported AI suggestion for one criterion (tasks 13.1-13.3 write them)."""
    suggestion_id: Id
    criterion_id: Id
    suggested_points: PointsText
    rationale: str | None
    # Citations stored only after the 13.3 checker accepted them (viva_grading_complete).
    segment_ids: list[Id] = Field(max_length=200)


class SuggestionVerdict(Strict):
    criterion_id: Id
    status: Literal["unsupported", "failed"]


class SubmissionWorkspace(Strict):
    submission_id: Id
    exam_id: Id
    exam_title: str
    status: SubmissionStatus
    error_message: str | None
    rubric: WorkspaceRubric
    my_scores: list[MyScore] = Field(max_length=20)
    ai_suggestions: list[AiSuggestion] = Field(max_length=20)
    suggestion_verdicts: list[SuggestionVerdict] = Field(max_length=20)
