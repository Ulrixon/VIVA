"""Models for GET /ClassSubmissions and GET /IndividualSubmission (task 11.1).

Contract: docs/api/submissions-contract.md. The *Record and ClassPage models
check the database reply (schema section 18); the others are the API
responses. Every model forbids extra fields, so a reply carrying anything
unexpected (scores, comments) is refused instead of passed on.
"""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

ID_PATTERN = r"^[1-9][0-9]{0,18}$"
UUID_PATTERN = r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
SubmissionStatus = Literal["uploaded", "transcribing", "ready_for_grading", "error", "graded", "approved"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SubmissionStudent(Strict):
    student_id: str = Field(pattern=UUID_PATTERN)
    email: str
    full_name: str | None


class SubmissionFields(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)
    status: SubmissionStatus
    error_message: str | None
    uploaded_at: AwareDatetime
    duration_ms: int | None = Field(ge=1)
    has_report: bool


class SubmissionRow(SubmissionFields):
    student: SubmissionStudent


class ClassStudent(Strict):
    student: SubmissionStudent
    submission: SubmissionFields | None


class ClassCounts(Strict):
    # Whole exam, not the page. Invited students (no account yet) are only counted.
    rostered: int = Field(ge=0)
    submitted: int = Field(ge=0)
    needs_attention: int = Field(ge=0)
    invited: int = Field(ge=0)


class ClassSubmissions(Strict):
    exam_id: str = Field(pattern=ID_PATTERN)
    counts: ClassCounts
    students: list[ClassStudent]
    next_cursor: str | None


class ViewLink(Strict):
    url: str
    expires_at: AwareDatetime


class QuestionVideoLink(ViewLink):
    question_id: str = Field(pattern=ID_PATTERN)


class IndividualSubmission(SubmissionRow):
    exam_id: str = Field(pattern=ID_PATTERN)
    is_active: bool
    video: ViewLink | None
    report: ViewLink | None
    question_videos: list[QuestionVideoLink] = Field(default_factory=list)


# Database replies (schema section 18).
class PageAfter(Strict):
    email: str
    student_id: str = Field(pattern=UUID_PATTERN)


class ClassPage(Strict):
    exam_id: str = Field(pattern=ID_PATTERN)
    counts: ClassCounts
    students: list[ClassStudent]
    next_after: PageAfter | None


class StorageKeys(Strict):
    video_key: str = Field(min_length=1)
    report_key: str | None = Field(min_length=1)


class SubmissionRecord(SubmissionRow):
    exam_id: str = Field(pattern=ID_PATTERN)
    is_active: bool
    storage: StorageKeys
