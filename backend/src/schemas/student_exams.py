"""Response models for GET /Exams, the student's list of exams to take, and GET /StudentExam."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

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
