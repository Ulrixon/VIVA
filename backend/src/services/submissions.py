"""Submission reads: call the SQL functions, check their replies, page and sign.

The SQL functions (schema section 18) decide who may read what. This layer
wraps the class list's position in an opaque cursor, refuses malformed or
mismatched replies, and turns object keys into short-lived view links so
keys never reach the client.
"""

import base64
import json
import re
from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic import ValidationError

from core.auth import CurrentUser
from core.errors import CodedHTTPException
from repositories.submissions import SubmissionsRepository, submissions_repository
from schemas.submissions import (
    UUID_PATTERN, ClassPage, ClassSubmissions, IndividualSubmission, QuestionVideoLink, SubmissionRecord, ViewLink,
)
from storage.question_recordings import question_clips
from storage.view_links import ViewLinkSigner, view_link_signer

MAX_CURSOR_LENGTH = 1024


def encode_cursor(exam_id: str, email: str, student_id: str) -> str:
    raw = json.dumps({"x": exam_id, "e": email, "s": student_id}, separators=(",", ":"))
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(cursor: str, exam_id: str) -> dict[str, str]:
    """The page position in a cursor from this exam's previous page.

    The cursor is not signed: an edited but well-formed cursor only moves
    the start of the page within an exam the caller may already read.
    """
    invalid = CodedHTTPException(422, "Invalid page cursor", "invalid_cursor")
    if len(cursor) > MAX_CURSOR_LENGTH:
        raise invalid
    try:
        data = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode())
    except (ValueError, UnicodeDecodeError):
        raise invalid from None
    if (
        not isinstance(data, dict) or set(data) != {"x", "e", "s"}
        or data["x"] != exam_id
        or not isinstance(data["e"], str) or not 0 < len(data["e"]) <= 255
        or not isinstance(data["s"], str) or not re.fullmatch(UUID_PATTERN, data["s"])
    ):
        raise invalid
    return {"email": data["e"], "student_id": data["s"]}


class SubmissionsService:
    def __init__(self, repository: SubmissionsRepository, signer: ViewLinkSigner | None):
        self.repository = repository
        self.signer = signer

    async def list_class(self, user: CurrentUser, exam_id: str, limit: int, cursor: str | None) -> ClassSubmissions:
        after = decode_cursor(cursor, exam_id) if cursor is not None else None
        unexpected = HTTPException(503, "Unexpected submission service response")
        try:
            page = ClassPage.model_validate(await self.repository.list_class(user.id, exam_id, limit, after))
        except ValidationError:
            raise unexpected from None
        students = [row.student.student_id for row in page.students]
        submissions = [row.submission.submission_id for row in page.students if row.submission]
        counts = page.counts
        if (
            page.exam_id != exam_id or len(students) > limit
            or len(set(students)) != len(students) or len(set(submissions)) != len(submissions)
            or len(students) > counts.rostered or counts.submitted > counts.rostered
            or counts.needs_attention > counts.submitted
            or (page.next_after is not None and (not students or page.next_after.student_id != students[-1]))
        ):
            raise unexpected
        next_cursor = None
        if page.next_after is not None:
            next_cursor = encode_cursor(exam_id, page.next_after.email, page.next_after.student_id)
        return ClassSubmissions(exam_id=exam_id, counts=counts, students=page.students, next_cursor=next_cursor)

    async def read(self, user: CurrentUser, submission_id: str) -> IndividualSubmission:
        unexpected = HTTPException(503, "Unexpected submission service response")
        try:
            record = SubmissionRecord.model_validate(await self.repository.read(user.id, submission_id))
        except ValidationError:
            raise unexpected from None
        if record.submission_id != submission_id or record.has_report != (record.storage.report_key is not None):
            raise unexpected
        # Signed only after the database allowed the read.
        if self.signer is None:
            raise CodedHTTPException(503, "Submission view links are not available", "view_links_unavailable")
        try:
            extra = {}
            preparing = False
            if record.storage.video_key.endswith("/answers.mp4"):
                if not record.storage.video_key.startswith(f"submissions/{record.exam_id}/{record.student.student_id}/"):
                    raise ValueError("Question recordings belong to a different submission")
                clips = question_clips(await self.repository.clips(submission_id), record.storage.video_key)
                links = []
                for clip in clips:
                    link = self.signer.sign("video", clip.key)
                    links.append(QuestionVideoLink(question_id=clip.question_id, url=link.url, expires_at=link.expires_at))
                extra["question_videos"] = links
                preparing = record.status in {"uploaded", "transcribing", "error"}
            video = None if preparing else self.signer.sign("video", record.storage.video_key)
            report = self.signer.sign("report", record.storage.report_key) if record.storage.report_key else None
        except ValueError:
            raise CodedHTTPException(503, "Submission view links are not available", "view_links_unavailable") from None
        fields = record.model_dump(exclude={"storage"})
        return IndividualSubmission(
            **fields,
            video=ViewLink(url=video.url, expires_at=video.expires_at) if video else None, **extra,
            report=ViewLink(url=report.url, expires_at=report.expires_at) if report else None,
        )


def submissions_service(
    repository: Annotated[SubmissionsRepository, Depends(submissions_repository)],
    signer: Annotated[ViewLinkSigner | None, Depends(view_link_signer)],
) -> SubmissionsService:
    return SubmissionsService(repository, signer)
