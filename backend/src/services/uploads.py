"""POST /UploadUrl: check the caller may upload, then presign an R2 PUT.

The order follows upload contract sections 5 and 6: exam and roster checks,
then content type and size, then the single-attempt rule.
"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

from fastapi import Depends, HTTPException

from core.auth import CurrentUser
from core.errors import CodedHTTPException
from repositories.uploads import UploadsRepository, uploads_repository
from schemas.uploads import CompleteUploadRequest, CompleteUploadResponse, UploadUrlRequest, UploadUrlResponse
from storage.presign import presign_url, r2_object_url
from storage.upload_token import ExpiredUploadToken, InvalidUploadToken, read_upload_token, sign_upload_token

LIMITS = {"video": 524288000, "report": 26214400}
TYPES = {"video": {"video/webm": "webm", "video/mp4": "mp4"}, "report": {"application/pdf": "pdf"}}
URL_LIFETIME = 1800
# shortcut: 24 h completion window after the link expires, the contract's example value (section 9); change here if the team picks another.
COMPLETION_GRACE = 86400

# Each fact that must be true, with the error raised when it is not.
ELIGIBILITY = [
    ("exam_found", 404, "exam_not_found", "Exam not found"),
    ("course_student", 403, "not_course_student", "You are not a student in this course"),
    ("rostered", 403, "not_rostered", "You are not on this exam's roster"),
    ("published", 403, "exam_not_published", "This exam is not published"),
]


def storage_unavailable() -> CodedHTTPException:
    return CodedHTTPException(503, "Upload storage is unavailable", "storage_unavailable")


class UploadsService:
    def __init__(self, repository: UploadsRepository):
        self.repository = repository

    async def create_upload_url(self, user: CurrentUser, body: UploadUrlRequest, now: datetime) -> UploadUrlResponse:
        facts = await self.repository.eligibility(user.id, body.exam_id)

        def fact(name: str) -> bool:
            value: Any = facts.get(name)
            if not isinstance(value, bool):
                raise HTTPException(503, "Unexpected upload service response")
            return value

        for name, status, code, detail in ELIGIBILITY:
            if not fact(name):
                raise CodedHTTPException(status, detail, code)
        if fact("closed"):
            raise CodedHTTPException(403, "The deadline for this exam has passed", "exam_closed")

        extension = TYPES[body.kind].get(body.content_type)
        if extension is None:
            raise CodedHTTPException(400, f"Content type not allowed for a {body.kind}", "unsupported_content_type")
        limit = LIMITS[body.kind]
        if body.size_bytes > limit:
            raise CodedHTTPException(413, "File is too large", "file_too_large", details={"maxSizeBytes": limit})
        if body.kind == "video" and fact("has_submission") and not fact("allow_multiple_attempts"):
            raise CodedHTTPException(409, "This exam allows one attempt", "resubmission_not_allowed")
        # A report is linked to the active submission, so the video comes first (schema section 25).
        if body.kind == "report" and not fact("has_submission"):
            raise CodedHTTPException(409, "Upload your video before your report", "submission_required")

        repo = self.repository
        bucket = repo.recordings_bucket if body.kind == "video" else repo.reports_bucket
        if not (repo.account_id and bucket and repo.access_key_id and repo.secret_access_key
                and repo.upload_token_secret):
            raise storage_unavailable()

        key = f"uploads/{body.exam_id}/{user.id}/{uuid.uuid4()}.{extension}"
        signed_at = now.replace(microsecond=0)
        expires_at = signed_at + timedelta(seconds=URL_LIFETIME)
        # The signed token is the pending-upload record: /CompleteUpload trusts only what it carries.
        try:
            upload_id = sign_upload_token({
                "sub": user.id, "exam": body.exam_id, "kind": body.kind, "type": body.content_type,
                "size": body.size_bytes, "key": key, "exp": int(expires_at.timestamp()) + COMPLETION_GRACE,
            }, repo.upload_token_secret)
            url = presign_url(
                "PUT", r2_object_url(repo.account_id, bucket, key),
                access_key_id=repo.access_key_id, secret_access_key=repo.secret_access_key,
                expires_in=URL_LIFETIME, now=signed_at,
                signed_headers={"Content-Type": body.content_type, "Content-Length": str(body.size_bytes)},
            )
        except ValueError:
            raise storage_unavailable() from None
        return UploadUrlResponse(
            upload_id=upload_id, upload_url=url, required_headers={"Content-Type": body.content_type},
            max_size_bytes=limit, expires_at=expires_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        )

    async def complete_upload(
        self, user: CurrentUser, body: CompleteUploadRequest, now: datetime,
    ) -> CompleteUploadResponse:
        # Contract section 8. The signed token stands in for the pending upload: it says what
        # /UploadUrl checked and promised, and nothing else is trusted from the client.
        repo = self.repository
        if not repo.upload_token_secret:
            raise storage_unavailable()
        try:
            claims = read_upload_token(body.upload_id, repo.upload_token_secret, int(now.timestamp()))
        except InvalidUploadToken:
            raise CodedHTTPException(404, "Upload not found", "upload_not_found") from None
        except ExpiredUploadToken:
            raise CodedHTTPException(410, "The upload window has closed; request a new upload URL", "upload_expired") from None
        except ValueError:  # secret too short to trust
            raise storage_unavailable() from None
        if claims["sub"] != user.id:
            raise CodedHTTPException(403, "This upload belongs to another user", "not_owner")
        kind = claims["kind"]
        bucket = repo.recordings_bucket if kind == "video" else repo.reports_bucket
        if kind not in TYPES or not bucket:
            raise storage_unavailable()
        await self.verify_object(bucket, claims["key"], claims["type"], claims["size"], now)
        # Roster, deadline, single attempt and replay are checked inside the same transaction as the link.
        if kind == "video":
            linked, at = await repo.complete_video(user.id, claims["exam"], claims["key"]), "uploaded_at"
        else:
            linked, at = await repo.complete_report(user.id, claims["exam"], claims["key"]), "attached_at"
        try:
            verified_at = datetime.fromisoformat(linked[at]).astimezone(timezone.utc)
            submission_id = linked["submission_id"]
        except (KeyError, TypeError, ValueError):
            raise HTTPException(503, "Unexpected upload service response") from None
        return CompleteUploadResponse(
            upload_id=body.upload_id, submission_id=submission_id, kind=kind, status="verified",
            size_bytes=claims["size"], content_type=claims["type"], verified_at=verified_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        )

    async def verify_object(self, bucket: str, key: str, expected_type: str, expected_size: int, now: datetime) -> None:
        # Contract section 8, step 5: trust R2's metadata, not the client's.
        head = await self.repository.head_object(bucket, key, now)
        if head is None:
            raise CodedHTTPException(422, "Upload not found in storage", "object_missing")
        size, content_type = head
        if size <= 0 or size != expected_size:
            raise CodedHTTPException(422, "Uploaded file size does not match", "object_size_mismatch")
        if content_type != expected_type:
            raise CodedHTTPException(422, "Uploaded file type does not match", "object_type_mismatch")


def uploads_service(
    repository: Annotated[UploadsRepository, Depends(uploads_repository)],
) -> UploadsService:
    return UploadsService(repository)
