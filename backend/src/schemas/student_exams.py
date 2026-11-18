"""Response models for GET /Exams, the student's list of exams to take."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StrictStr

SubmissionStatus = Literal["uploaded", "transcribing", "ready_for_grading", "error", "graded", "approved"]


class StudentSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid")

    submission_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    status: SubmissionStatus


class StudentExam(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exam_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    course_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    title: str
    due_at: AwareDatetime | None
    # Only published exams are listed; anything else is a server fault.
    is_published: Literal[True]
    submission: StudentSubmission | None


class StudentExamList(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: str
    exams: list[StudentExam]


class StudentExamQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    prompt: StrictStr = Field(min_length=1, max_length=20000)


class StudentSavedSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid")

    submission_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    status: SubmissionStatus
    submitted_at: AwareDatetime
    has_report: StrictBool


class StudentExamDetail(BaseModel):
    """Student-safe exam content: never include sample answers, rubric or object keys."""

    model_config = ConfigDict(extra="forbid")

    student_id: str
    exam_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    course_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    title: StrictStr = Field(min_length=1, max_length=255)
    due_at: AwareDatetime | None
    instructions: StrictStr = Field(max_length=100000)
    allow_multiple_attempts: StrictBool
    can_submit: StrictBool
    questions: list[StudentExamQuestion] = Field(max_length=1000)
    submission: StudentSavedSubmission | None


class StudentQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    question_number: int = Field(ge=1)
    prompt: str


class StudentExamContent(BaseModel):
    """What the Take Your Oral Exam page shows; never sample answers or the rubric (schema section 26)."""

    model_config = ConfigDict(extra="forbid")

    exam_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    course_id: str = Field(pattern=r"^[1-9][0-9]{0,18}$")
    title: str
    instructions: str | None
    due_at: AwareDatetime | None
    questions: list[StudentQuestion]
