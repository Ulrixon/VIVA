"""GET /Feedback (task 16.1, schema section 36). Contract: docs/api/feedback-contract.md."""

from datetime import datetime
from typing import Literal

from pydantic import Field

from schemas.grade_export import DECIMAL_PATTERN
from schemas.submissions import ID_PATTERN, UUID_PATTERN, Strict


class PendingFeedback(Strict):
    student_id: str = Field(pattern=UUID_PATTERN)
    exam_id: str = Field(pattern=ID_PATTERN)
    submission_id: str = Field(pattern=ID_PATTERN)
    approved: Literal[False]


class FeedbackCriterion(Strict):
    criterion_id: str = Field(pattern=ID_PATTERN)
    name: str
    score: str = Field(pattern=DECIMAL_PATTERN)
    max_points: str = Field(pattern=DECIMAL_PATTERN)
    comment: str | None
    evidence_start_ms: int | None = Field(ge=0)


class FeedbackStorage(Strict):
    video_key: str = Field(min_length=1)


class ApprovedRecord(Strict):
    """The database reply; storage never leaves the backend."""
    student_id: str = Field(pattern=UUID_PATTERN)
    exam_id: str = Field(pattern=ID_PATTERN)
    submission_id: str = Field(pattern=ID_PATTERN)
    approved: Literal[True]
    final_comment: str | None
    criteria: list[FeedbackCriterion]
    storage: FeedbackStorage


class FeedbackVideo(Strict):
    url: str
    expires_at: datetime
    mime_type: Literal["video/mp4", "video/webm"]


class ApprovedFeedback(Strict):
    student_id: str
    exam_id: str
    submission_id: str
    approved: Literal[True]
    final_comment: str | None
    criteria: list[FeedbackCriterion]
    video: FeedbackVideo
