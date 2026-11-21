"""Models for GET /DoubleGrading (task 20.2, schema section 31).

Contract: docs/api/double-grading-contract.md. Extra fields are refused, so
a database reply carrying anything unexpected is never shown to a grader.
"""

from typing import Annotated, Literal

from pydantic import AfterValidator, Field, StrictBool, StrictInt

from schemas.exams import bigint_id
from schemas.grade_approval import UTC_SECONDS
from schemas.grade_export import DECIMAL_PATTERN, Strict
from schemas.submissions import ID_PATTERN, UUID_PATTERN

Id = Annotated[str, Field(pattern=ID_PATTERN), AfterValidator(bigint_id)]
Decimal = Annotated[str, Field(pattern=DECIMAL_PATTERN)]
Ms = Annotated[StrictInt, Field(ge=0, le=2147483647)]
# A rubric has at most 20 criteria and a grader at most 100 intervals (POST /SubmitScore).
MAX_CRITERIA = 20
MAX_INTERVALS = 100
MAX_GRADERS = 10


class Criterion(Strict):
    id: Id
    name: str = Field(min_length=1, max_length=255)
    max_points: Decimal


class GraderScore(Strict):
    criterion_id: Id
    points: Decimal
    decision: Literal["accepted", "overridden", "annotated"]
    comment: str | None
    ai_suggestion_id: Id | None
    updated_at: str = Field(pattern=UTC_SECONDS)


class GraderInterval(Strict):
    start_ms: Ms
    end_ms: Ms
    criterion_id: Id | None
    note: str | None = Field(max_length=500)


class Grader(Strict):
    grader_id: str = Field(pattern=UUID_PATTERN)
    full_name: str | None = Field(max_length=255)
    email: str = Field(min_length=3, max_length=320)
    role: Literal["main", "second"]
    is_caller: StrictBool
    finished: StrictBool
    # Blind grading: another grader's scores and intervals are null until the submission is complete.
    hidden: StrictBool
    scores: list[GraderScore] | None = Field(max_length=MAX_CRITERIA)
    intervals: list[GraderInterval] | None = Field(max_length=MAX_INTERVALS)


class DoubleGrading(Strict):
    submission_id: Id
    exam_id: Id
    double_graded: StrictBool
    complete: StrictBool
    criteria: list[Criterion] = Field(max_length=MAX_CRITERIA)
    graders: list[Grader] = Field(max_length=MAX_GRADERS)
