"""The database reply behind GET /TaDrift (task 20.6, schema section 35).

Contract: docs/api/ta-drift-contract.md. Extra fields are refused.
"""

from typing import Literal

from pydantic import Field

from schemas.grade_export import DECIMAL_PATTERN, Strict
from schemas.grader_agreement import UUID_PATTERN, Criterion
from schemas.submissions import ID_PATTERN


class Totals(Strict):
    criterion_id: str = Field(pattern=ID_PATTERN)
    scores: int = Field(ge=1, le=1_000_000)
    total: str = Field(pattern=DECIMAL_PATTERN)


class Ta(Strict):
    id: str = Field(pattern=UUID_PATTERN)
    full_name: str | None = Field(max_length=255)
    email: str = Field(max_length=255)
    criteria: list[Totals]


class TaDriftReply(Strict):
    exam_id: str = Field(pattern=ID_PATTERN)
    viewer_role: Literal["instructor", "ta"]
    criteria: list[Criterion]
    instructors: list[Totals]
    tas: list[Ta]
