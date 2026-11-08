"""Models for POST /SubmitScore (task 12.1 contract, schema function viva_score_submit)."""

from typing import Annotated, Any, Literal

from pydantic import AfterValidator, Field, StrictBool, StrictInt, StringConstraints

from schemas.exams import Points, bigint_id, blank_to_none, storable
from schemas.speakers import Strict
from schemas.submissions import ID_PATTERN, UUID_PATTERN

Id = Annotated[str, Field(pattern=ID_PATTERN), AfterValidator(bigint_id)]
Comment = Annotated[
    Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(storable)] | None,
    AfterValidator(blank_to_none),
]


class ScoreRequest(Strict):
    submission_id: Id
    criterion_id: Id
    points: Points
    decision: Literal["accepted", "overridden", "annotated"]
    comment: Comment = None
    ai_suggestion_id: Id | None = None
    time_spent_ms: Annotated[StrictInt, Field(ge=0, le=2147483647)] | None = None  # INTEGER column
    take_over: StrictBool = False
    # The grader is the caller (contract): a grader_id in the body is accepted and never used.
    grader_id: Any = Field(default=None, exclude=True)

    def cross_field_error(self) -> None:  # required by read_body
        return None


class Score(Strict):
    score_id: Id
    submission_id: Id
    criterion_id: Id
    grader_id: Annotated[str, Field(pattern=UUID_PATTERN)]
    is_main_grader: bool
    points: Annotated[str, Field(pattern=r"^[0-9]{1,3}\.[0-9]{2}$")]
    decision: Literal["accepted", "overridden", "annotated"]
    comment: str | None
    ai_suggestion_id: Id | None
    created_at: str
    updated_at: str
