"""Models for preliminary grading (task 13.2 slice B, schema section 29, docs/api/grading-jobs-contract.md)."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from schemas.submissions import ID_PATTERN

# viva_grading_fail's format: the worker's codes (arc_timeout, arc_http_503, ...) and check_reply's.
REASON_PATTERN = r"^[a-z][a-z0-9_]{0,39}$"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class StartRequest(Strict):
    submission_id: str = Field(pattern=ID_PATTERN)


class GradingJob(Strict):
    job_id: str = Field(pattern=ID_PATTERN)
    submission_id: str = Field(pattern=ID_PATTERN)
    state: Literal["queued", "running", "done", "failed"]
    reason: str | None = Field(pattern=REASON_PATTERN)
    requested_at: AwareDatetime
    finished_at: AwareDatetime | None


class StartReply(Strict):
    job: GradingJob
    started: bool


class StatusReply(Strict):
    job: GradingJob | None


class WorkerResult(Strict):
    """The grading worker's /result body: exactly one of ARC's reply or a reason code."""
    job_id: str = Field(pattern=ID_PATTERN)
    response: dict | None = None
    error: str | None = Field(default=None, pattern=REASON_PATTERN)

    def cross_field_error(self) -> str | None:
        if (self.response is None) == (self.error is None):
            return "Send exactly one of response or error"
        return None
