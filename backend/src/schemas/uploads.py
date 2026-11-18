"""Request and response bodies for POST /UploadUrl (upload contract section 6)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr
from pydantic.alias_generators import to_camel


class UploadUrlRequest(BaseModel):
    # camelCase on the wire (contract section 4); unknown fields such as a
    # studentId are ignored, since the caller comes only from the token.
    model_config = ConfigDict(alias_generator=to_camel)

    exam_id: StrictInt = Field(gt=0, le=2**63 - 1)
    kind: Literal["video", "report"]
    # Legacy callers complete their video first; atomic callers stage both files.
    finalization: Literal["legacy", "atomic"] = "legacy"
    content_type: StrictStr
    size_bytes: StrictInt = Field(ge=1)


class CompleteUploadRequest(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel)

    upload_id: StrictStr = Field(min_length=1)


class CompleteUploadResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    upload_id: str
    submission_id: int
    kind: Literal["video", "report"]
    status: Literal["verified"]
    size_bytes: int
    content_type: str
    verified_at: str


class UploadUrlResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    upload_id: str
    upload_url: str
    required_headers: dict[str, str]
    max_size_bytes: int
    expires_at: str


class VerifyUploadRequest(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel)

    upload_id: StrictStr = Field(min_length=1, max_length=4096)


class VerifyUploadResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    upload_id: str
    kind: Literal["video", "report"]
    status: Literal["verified"] = "verified"
    size_bytes: int
    content_type: str
    verified_at: str


class SubmitExamRequest(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel)

    video_upload_id: StrictStr = Field(min_length=1, max_length=4096)
    report_upload_id: StrictStr = Field(min_length=1, max_length=4096)


class SubmitExamResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    submission_id: str
    exam_id: str
    student_id: str
    status: Literal["uploaded", "transcribing", "ready_for_grading", "graded", "approved", "error"]
    submitted_at: str
    video_upload_id: str
    report_upload_id: str
    replay: bool
