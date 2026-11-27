"""The database reply behind GET /ExamStatistics (task 17.2, schema section 34).

Contract: docs/api/exam-statistics-contract.md. The route passes the reply on
unchanged, so it is checked strictly: no extra fields and no type coercion.
"""

from pydantic import ConfigDict, Field

from schemas.grade_export import DECIMAL_PATTERN, Strict
from schemas.submissions import ID_PATTERN, UUID_PATTERN, SubmissionStatus

Count = Field(ge=0)
DecimalText = Field(pattern=DECIMAL_PATTERN)


class Exact(Strict):
    model_config = ConfigDict(extra="forbid", strict=True)


class Summary(Exact):
    rostered: int = Count
    submitted: int = Count
    graded: int = Count
    approved: bool
    mean: str | None = DecimalText
    median: str | None = DecimalText
    min: str | None = DecimalText
    max: str | None = DecimalText
    std_dev: str | None = DecimalText


class Band(Exact):
    from_percent: int = Count
    to_percent: int = Count
    students: int = Count


class Criterion(Exact):
    id: str = Field(pattern=ID_PATTERN)
    position: int = Count
    name: str = Field(min_length=1, max_length=255)
    max_points: str = DecimalText
    graded: int = Count
    mean: str | None = DecimalText
    mean_percent: str | None = DecimalText
    min: str | None = DecimalText
    max: str | None = DecimalText


class ReviewTime(Exact):
    submissions: int = Count
    total_ms: int = Count
    mean_ms: int | None = Count
    median_ms: int | None = Count


class AiAssist(Exact):
    scores: int = Count
    with_suggestion_available: int = Count
    started_from_suggestion: int = Count
    accepted: int = Count
    overridden: int = Count
    annotated: int = Count
    mean_abs_difference: str | None = DecimalText


class Student(Exact):
    student_id: str = Field(pattern=UUID_PATTERN)
    full_name: str | None = Field(max_length=255)
    email: str = Field(min_length=1, max_length=320)
    submission_id: str | None = Field(pattern=ID_PATTERN)
    status: SubmissionStatus | None
    graded: bool
    score: str | None = DecimalText


class ExamStatisticsReply(Exact):
    exam_id: str = Field(pattern=ID_PATTERN)
    course_id: str = Field(pattern=ID_PATTERN)
    title: str = Field(min_length=1, max_length=255)
    points_possible: str = DecimalText
    summary: Summary
    distribution: list[Band] = Field(max_length=10)
    criteria: list[Criterion] = Field(max_length=100)
    review_time: ReviewTime
    ai_assist: AiAssist
    students: list[Student] = Field(max_length=2000)
