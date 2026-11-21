"""Models for POST /SubmitScore (task 12.1 contract, task 12.2 intervals, schema function viva_score_submit)."""

from typing import Annotated, Any, Literal

from pydantic import AfterValidator, Field, StrictBool, StrictInt, StringConstraints, model_validator

from schemas.exams import Points, bigint_id, blank_to_none, storable
from schemas.speakers import Strict
from schemas.submissions import ID_PATTERN, UUID_PATTERN

Id = Annotated[str, Field(pattern=ID_PATTERN), AfterValidator(bigint_id)]
Comment = Annotated[
    Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(storable)] | None,
    AfterValidator(blank_to_none),
]
Note = Annotated[
    Annotated[str, StringConstraints(strip_whitespace=True, max_length=500), AfterValidator(storable)] | None,
    AfterValidator(blank_to_none),
]
Ms = Annotated[StrictInt, Field(ge=0, le=2147483647)]  # INTEGER column


class Interval(Strict):
    """A time range the grader marked on the video (grader_intervals)."""

    start_ms: Ms
    end_ms: Ms
    criterion_id: Id | None = None
    note: Note = None

    @model_validator(mode="after")
    def end_after_start(self):
        if self.end_ms <= self.start_ms:
            raise ValueError("end_ms must be after start_ms")
        return self


class ScoreRequest(Strict):
    submission_id: Id
    criterion_id: Id
    points: Points
    decision: Literal["accepted", "overridden", "annotated"]
    comment: Comment = None
    ai_suggestion_id: Id | None = None
    time_spent_ms: Ms | None = None
    take_over: StrictBool = False
    # None keeps the grader's saved intervals; a list (even empty) replaces them.
    intervals: Annotated[list[Interval], Field(max_length=100)] | None = None
    # The grader is the caller (contract): a grader_id in the body is accepted and never used.
    grader_id: Any = Field(default=None, exclude=True)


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
