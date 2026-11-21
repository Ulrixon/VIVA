"""The database reply behind GET /GraderAgreement (task 20.3, schema section 29).

Contract: docs/api/grader-agreement-contract.md. Extra fields are refused.
"""

from pydantic import Field

from schemas.grade_export import DECIMAL_PATTERN, Strict
from schemas.submissions import ID_PATTERN

UUID_PATTERN = r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"


class Criterion(Strict):
    id: str = Field(pattern=ID_PATTERN)
    name: str = Field(min_length=1, max_length=255)
    max_points: str = Field(pattern=DECIMAL_PATTERN)


class Grader(Strict):
    id: str = Field(pattern=UUID_PATTERN)
    full_name: str | None = Field(max_length=255)
    email: str = Field(max_length=255)


class ScorePairRow(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    criterion_id: str = Field(pattern=ID_PATTERN)
    grader_a: str = Field(pattern=UUID_PATTERN)
    grader_b: str = Field(pattern=UUID_PATTERN)
    points_a: str = Field(pattern=DECIMAL_PATTERN)
    points_b: str = Field(pattern=DECIMAL_PATTERN)


class GraderAgreementReply(Strict):
    exam_id: str = Field(pattern=ID_PATTERN)
    criteria: list[Criterion]
    graders: list[Grader]
    pairs: list[ScorePairRow]
