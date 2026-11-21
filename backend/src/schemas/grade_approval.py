"""Models for GET /GradeApproval and POST /ApproveGrades (task 12.4, schema section 28).

Contract: docs/api/grade-approval-contract.md. Extra fields are refused, so
a database reply carrying anything unexpected is never shown as a grade.
"""

from typing import Annotated

from pydantic import AfterValidator, Field, StrictBool, StrictInt

from schemas.exams import bigint_id
from schemas.grade_export import DECIMAL_PATTERN, Strict
from schemas.submissions import ID_PATTERN, UUID_PATTERN, SubmissionStatus

Id = Annotated[str, Field(pattern=ID_PATTERN), AfterValidator(bigint_id)]
Count = Annotated[StrictInt, Field(ge=0)]
Decimal = Annotated[str, Field(pattern=DECIMAL_PATTERN)]
UTC_SECONDS = r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$"
# The approval list holds at most this many submissions, like the class list.
MAX_SUBMISSIONS = 1000


class ApproveRequest(Strict):
    exam_id: Id


class Approver(Strict):
    full_name: str | None = Field(max_length=255)
    email: str = Field(min_length=3, max_length=320)


class Approval(Strict):
    approved_at: str = Field(pattern=UTC_SECONDS)
    approved_by: Approver | None


class ApprovalSubmission(Strict):
    submission_id: Id
    student_id: str = Field(pattern=UUID_PATTERN)
    full_name: str | None = Field(max_length=255)
    email: str = Field(min_length=3, max_length=320)
    status: SubmissionStatus
    scored: Count
    # The main grader's total; null when nobody has saved a main score yet.
    score: Decimal | None
    complete: StrictBool


class GradeApproval(Strict):
    exam_id: Id
    title: str = Field(min_length=1, max_length=255)
    criteria_count: Count
    points_possible: Decimal
    rostered: Count
    approval: Approval | None
    submissions: list[ApprovalSubmission] = Field(max_length=MAX_SUBMISSIONS)
