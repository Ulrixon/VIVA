"""Request and response models for POST /UploadAssignment (create an exam).

Contract: docs/api/upload-assignment-contract.md. Field rules are checked
here; rules that compare fields (numbering, duplicates, points) are in
ExamCreate.cross_field_error so the API can return one plain message.
"""

import re
from decimal import Decimal
from typing import Annotated

from pydantic import (
    AfterValidator, AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, StrictBool, StrictInt, StringConstraints,
)

BIGINT_ID = r"^[1-9][0-9]{0,18}$"
MAX_BIGINT = 9223372036854775807
# Below U+0020 and U+007F to U+009F: never valid in a one-line name.
CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f]")
# Postgres can't store NUL, and a lone surrogate can't be encoded as UTF-8.
UNSTORABLE = re.compile(r"[\x00\ud800-\udfff]")


def storable(value: str) -> str:
    if UNSTORABLE.search(value):
        raise ValueError("Text contains a character that can't be saved")
    return value


def one_line(value: str) -> str:
    if CONTROL.search(value):
        raise ValueError("Use a single line without control characters")
    return value


def blank_to_none(value: str | None) -> str | None:
    return value if value else None


def bigint_id(value: str) -> str:
    if int(value) > MAX_BIGINT:
        raise ValueError("ID exceeds PostgreSQL BIGINT")
    return value


def iso_timestamp(value):
    if not isinstance(value, str):
        raise ValueError("Use an ISO-8601 timestamp with a UTC offset")
    return value


def Text(max_length: int, *rules):
    """Required text, trimmed, 1 to max_length characters."""
    return Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length),
        AfterValidator(storable), *(AfterValidator(rule) for rule in rules),
    ]


def OptionalText(max_length: int):
    """Text or null, trimmed; blank text is saved as null."""
    return Annotated[
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=max_length), AfterValidator(storable)] | None,
        AfterValidator(blank_to_none),
    ]


Points = Annotated[Decimal, Field(ge=0, max_digits=5, decimal_places=2)]


class LevelIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: Text(80, one_line)
    points: Points
    description: OptionalText(2000)


class CriterionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    position: StrictInt
    name: Text(255, one_line)
    description: OptionalText(5000)
    max_points: Annotated[Decimal, Field(gt=0, max_digits=5, decimal_places=2)]
    levels: list[LevelIn] = Field(min_length=1, max_length=10)


class QuestionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_number: StrictInt
    prompt: Text(5000)
    sample_answer: OptionalText(10000)


class ExamCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    course_id: Annotated[str, Field(pattern=BIGINT_ID), AfterValidator(bigint_id)]
    title: Text(255, one_line)
    instructions: OptionalText(10000)
    # Optional: the schema default. The settings API does not set it.
    allow_multiple_attempts: StrictBool = True
    questions: list[QuestionIn] = Field(min_length=1, max_length=50)
    # Optional while the Exam Builder has no rubric step: an exam may be
    # created without criteria and get its rubric later.
    rubric: list[CriterionIn] = Field(default_factory=list, max_length=20)

    def cross_field_error(self) -> str | None:
        return questions_error(self.questions) or rubric_error(self.rubric)

    def rpc_payload(self) -> dict:
        """The validated body with points as 2-decimal strings for NUMERIC(5,2)."""
        payload = self.model_dump()
        format_points(payload["rubric"])
        return payload


EDITABLE = ("title", "instructions", "allow_multiple_attempts", "questions", "rubric")


class ExamUpdate(BaseModel):
    """PUT /UpdateAssignment: a field that is sent replaces it; one left out is unchanged."""

    model_config = ConfigDict(extra="forbid")

    exam_id: Annotated[str, Field(pattern=BIGINT_ID), AfterValidator(bigint_id)]
    expected_updated_at: Annotated[AwareDatetime, BeforeValidator(iso_timestamp)]
    # Defaults are never validated, so None means "not sent". A null that is
    # sent fails the field's type, except instructions, where null clears it.
    title: Text(255, one_line) = None
    instructions: OptionalText(10000) = None
    allow_multiple_attempts: StrictBool = None
    questions: list[QuestionIn] = Field(None, min_length=1, max_length=50)
    rubric: list[CriterionIn] = Field(None, max_length=20)

    def changed(self) -> list[str]:
        return [name for name in EDITABLE if name in self.model_fields_set]

    def cross_field_error(self) -> str | None:
        if not self.changed():
            return "Change at least one of: " + ", ".join(EDITABLE)
        return (questions_error(self.questions) if self.questions is not None else None) or (
            rubric_error(self.rubric) if self.rubric is not None else None
        )

    def rpc_changes(self) -> dict:
        """Only the fields being changed, with points as 2-decimal strings."""
        changes = self.model_dump(include=set(self.changed()))
        if "rubric" in changes:
            format_points(changes["rubric"])
        return changes


def questions_error(questions: list[QuestionIn]) -> str | None:
    if [q.question_number for q in questions] != list(range(1, len(questions) + 1)):
        return "Number questions 1, 2, 3, ... in order"
    return None


def rubric_error(rubric: list[CriterionIn]) -> str | None:
    if [c.position for c in rubric] != list(range(1, len(rubric) + 1)):
        return "Number rubric criteria 1, 2, 3, ... in order"
    names = [c.name.casefold() for c in rubric]
    if len(set(names)) != len(names):
        return "Rubric criterion names must be unique"
    for criterion in rubric:
        labels = [level.label.casefold() for level in criterion.levels]
        if len(set(labels)) != len(labels):
            return f"Level labels must be unique within criterion {criterion.position}"
        if any(level.points > criterion.max_points for level in criterion.levels):
            return f"Level points can't exceed max_points in criterion {criterion.position}"
    return None


def format_points(rubric: list[dict]) -> None:
    for criterion in rubric:
        criterion["max_points"] = f"{criterion['max_points']:.2f}"
        for level in criterion["levels"]:
            level["points"] = f"{level['points']:.2f}"


Id = Annotated[str, Field(pattern=BIGINT_ID)]
PointsText = Annotated[str, Field(pattern=r"^[0-9]{1,3}\.[0-9]{2}$")]
# Up to 20 criteria at 999.99 points each.
TotalPointsText = Annotated[str, Field(pattern=r"^[0-9]{1,5}\.[0-9]{2}$")]


class LevelOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level_id: Id
    label: str
    points: PointsText
    description: str | None


class CriterionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    criterion_id: Id
    position: int
    name: str
    description: str | None
    max_points: PointsText
    levels: list[LevelOut]


class QuestionOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: Id
    question_number: int
    prompt: str
    sample_answer: str | None


class ExamContent(BaseModel):
    """The saved exam, as returned by create, update and the read for editing."""

    model_config = ConfigDict(extra="forbid")

    exam_id: Id
    course_id: Id
    title: str
    instructions: str | None
    allow_multiple_attempts: StrictBool
    is_published: StrictBool
    due_at: AwareDatetime | None
    total_points: TotalPointsText
    created_at: AwareDatetime
    updated_at: AwareDatetime
    # True once a student has submitted: questions and rubric are locked.
    content_locked: StrictBool
    questions: list[QuestionOut]
    rubric: list[CriterionOut]
