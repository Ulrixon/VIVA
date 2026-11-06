"""The database reply behind GET /ExportGrades (task 15.2, schema section 19).

Contract: docs/api/grade-export-contract.md. Extra fields are refused, so a
reply carrying anything unexpected is never written into a CSV.
"""

from pydantic import BaseModel, ConfigDict, Field

from schemas.submissions import ID_PATTERN

# Non-negative decimal text with no trailing zeros, as trim_scale() writes it.
DECIMAL_PATTERN = r"^(0|[1-9][0-9]{0,5})(\.[0-9]*[1-9])?$"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExportStudent(Strict):
    email: str = Field(pattern=r"^[^@\s]+@[vV][tT]\.[eE][dD][uU]$", max_length=255)
    full_name: str | None = Field(max_length=255)
    sis_user_id: str | None = Field(max_length=64)
    score: str = Field(pattern=DECIMAL_PATTERN)
    comment: str | None


class GradeExport(Strict):
    exam_id: str = Field(pattern=ID_PATTERN)
    title: str = Field(min_length=1, max_length=255)
    points_possible: str = Field(pattern=DECIMAL_PATTERN)
    students: list[ExportStudent]
