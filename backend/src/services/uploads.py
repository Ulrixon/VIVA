"""POST /UploadUrl: check the caller may upload, then presign an R2 PUT.

The order follows upload contract sections 5 and 6: exam and roster checks,
then content type and size, then the single-attempt rule.
"""

import hashlib
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

from fastapi import Depends, HTTPException

from core.auth import CurrentUser
from core.errors import CodedHTTPException
from repositories.uploads import UploadsRepository, uploads_repository
from schemas.uploads import (
    CompleteUploadRequest, CompleteUploadResponse, SubmitExamRequest, SubmitExamResponse,
    UploadUrlRequest, UploadUrlResponse, VerifyUploadRequest, VerifyUploadResponse,
    SubmitQuestionExamRequest, SubmitQuestionExamResponse, SubmissionConfirmation,
)
from storage.presign import presign_url, r2_object_url
from storage.submission_objects import SubmissionObject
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
        if body.kind == "report" and body.finalization == "legacy" and not fact("has_submission"):
            raise CodedHTTPException(409, "Upload your video before your report", "submission_required")

        repo = self.repository
        bucket = repo.recordings_bucket if body.kind == "video" else repo.reports_bucket
        if not (repo.account_id and bucket and repo.access_key_id and repo.secret_access_key
                and repo.upload_token_secret):
            raise storage_unavailable()

        key_prefix = f"uploads/{body.exam_id}/{user.id}"
        extra_claims = {}
        headers = {"Content-Type": body.content_type}
        if body.question_id is not None:
            if body.kind != "video" or body.finalization != "atomic" or int(body.question_id) > 2**63 - 1:
                raise CodedHTTPException(400, "Choose a question for an exam video", "invalid_request")
            if not await repo.question_exists(body.exam_id, body.question_id):
                raise CodedHTTPException(409, "The saved questions changed. Reopen the exam and review your answers.", "question_set_changed")
            key_prefix = f"question-videos/{body.exam_id}/{user.id}/{body.question_id}"
            extra_claims["question"] = body.question_id
            # This grant can create the clip once. Even an unexpired browser URL cannot replace it.
            headers["If-None-Match"] = "*"
        key = f"{key_prefix}/{uuid.uuid4()}.{extension}"
        signed_at = now.replace(microsecond=0)
        expires_at = signed_at + timedelta(seconds=URL_LIFETIME)
        # The signed token is the pending-upload record: /CompleteUpload trusts only what it carries.
        try:
            upload_id = sign_upload_token({
                "sub": user.id, "exam": body.exam_id, "kind": body.kind, "type": body.content_type,
                "size": body.size_bytes, "key": key, "exp": int(expires_at.timestamp()) + COMPLETION_GRACE, **extra_claims,
            }, repo.upload_token_secret)
            url = presign_url(
                "PUT", r2_object_url(repo.account_id, bucket, key),
                access_key_id=repo.access_key_id, secret_access_key=repo.secret_access_key,
                expires_in=URL_LIFETIME, now=signed_at,
                signed_headers={**headers, "Content-Length": str(body.size_bytes)},
            )
        except ValueError:
            raise storage_unavailable() from None
        return UploadUrlResponse(
            upload_id=upload_id, upload_url=url, required_headers=headers,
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
        if "question" in claims:
            raise CodedHTTPException(400, "Submit all question videos together", "invalid_upload_pair")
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

    def owned_upload(self, user: CurrentUser, upload_id: str, now: datetime, *, verified_question: bool = False) -> dict:
        try:
            claims = read_upload_token(upload_id, self.repository.upload_token_secret, int(now.timestamp()))
        except InvalidUploadToken:
            raise CodedHTTPException(404, "Upload not found", "upload_not_found") from None
        except ExpiredUploadToken:
            raise CodedHTTPException(410, "The upload window has closed; request a new upload URL", "upload_expired") from None
        except (TypeError, ValueError):
            raise storage_unavailable() from None
        if claims.get("sub") != user.id:
            raise CodedHTTPException(403, "This upload belongs to another user", "not_owner")
        exam, kind, size = claims.get("exam"), claims.get("kind"), claims.get("size")
        content_type, key = claims.get("type"), claims.get("key")
        if (isinstance(exam, bool) or not isinstance(exam, int) or not 0 < exam <= 2**63 - 1
                or not isinstance(kind, str) or kind not in TYPES
                or not isinstance(content_type, str) or content_type not in TYPES[kind]
                or isinstance(size, bool) or not isinstance(size, int) or not 0 < size <= LIMITS[kind]
                or not isinstance(key, str)):
            raise CodedHTTPException(404, "Upload not found", "upload_not_found")
        prefix = f"uploads/{exam}/{user.id}/"
        if (claims.get("verified") is True) != verified_question:
            raise CodedHTTPException(422, "Verify each question video before submitting", "unverified_question")
        if "question" in claims:
            question = claims["question"]
            if kind != "video" or not isinstance(question, str) or not re.fullmatch(r"[1-9][0-9]{0,18}", question):
                raise CodedHTTPException(404, "Upload not found", "upload_not_found")
            prefix = f"question-videos/{exam}/{user.id}/{question}/"
        extension = TYPES[kind][content_type]
        if not key.startswith(prefix) or not re.fullmatch(r"[a-fA-F0-9-]{36}\." + extension, key[len(prefix):]):
            raise CodedHTTPException(404, "Upload not found", "upload_not_found")
        return claims

    async def require_submission_eligibility(self, user: CurrentUser, exam_id: int) -> None:
        facts = await self.repository.eligibility(user.id, exam_id)
        for name, status, code, detail in ELIGIBILITY:
            if not isinstance(facts.get(name), bool):
                raise HTTPException(503, "Unexpected upload service response")
            if not facts[name]:
                raise CodedHTTPException(status, detail, code)
        if not isinstance(facts.get("closed"), bool):
            raise HTTPException(503, "Unexpected upload service response")
        if facts["closed"]:
            raise CodedHTTPException(403, "The deadline for this exam has passed", "exam_closed")

    def check_submission_object(self, object_info: SubmissionObject | None, claims: dict) -> SubmissionObject:
        if object_info is None:
            raise CodedHTTPException(422, "Upload not found in storage", "object_missing")
        if object_info.size <= 0 or object_info.size != claims["size"]:
            raise CodedHTTPException(422, "Uploaded file size does not match", "object_size_mismatch")
        if object_info.content_type != claims["type"]:
            raise CodedHTTPException(422, "Uploaded file type does not match", "object_type_mismatch")
        prefix = object_info.prefix
        valid = (prefix.startswith(b"%PDF-") if claims["kind"] == "report" else
                 prefix.startswith(b"\x1aE\xdf\xa3") if claims["type"] == "video/webm" else prefix[4:8] == b"ftyp")
        if not valid:
            raise CodedHTTPException(422, "The file contents do not match the selected file type", "object_content_invalid")
        return object_info

    async def verify_upload(self, user: CurrentUser, body: VerifyUploadRequest, now: datetime) -> VerifyUploadResponse:
        claims = self.owned_upload(user, body.upload_id, now)
        await self.require_submission_eligibility(user, claims["exam"])
        bucket = self.repository.recordings_bucket if claims["kind"] == "video" else self.repository.reports_bucket
        if not bucket:
            raise storage_unavailable()
        self.check_submission_object(await self.repository.inspect_submission_object(bucket, claims["key"], now), claims)
        proof = sign_upload_token({**claims, "verified": True}, self.repository.upload_token_secret) if "question" in claims else None
        return VerifyUploadResponse(upload_id=body.upload_id, kind=claims["kind"], size_bytes=claims["size"],
                                    content_type=claims["type"], verified_at=now.strftime("%Y-%m-%dT%H:%M:%SZ"), question_receipt=proof)

    def submission_receipt(self, user: CurrentUser, report_id: str, exam_id: int, linked: dict) -> SubmissionConfirmation:
        try:
            submission_id = str(linked["submission_id"])
            if (not re.fullmatch(r"[1-9][0-9]{0,18}", submission_id) or linked["student_id"] != user.id
                    or str(linked["exam_id"]) != str(exam_id) or not isinstance(linked["replay"], bool)):
                raise ValueError
            stamp = datetime.fromisoformat(linked["uploaded_at"])
            if stamp.tzinfo is None:
                raise ValueError
            return SubmissionConfirmation(submission_id=submission_id, exam_id=str(exam_id), student_id=user.id,
                                      status=linked["status"], submitted_at=stamp.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
                                      report_upload_id=report_id,
                                      replay=linked["replay"])
        except (KeyError, TypeError, ValueError):
            raise HTTPException(503, "Submission confirmation could not be verified") from None

    async def submit_exam(self, user: CurrentUser, body: SubmitExamRequest, now: datetime) -> SubmitExamResponse:
        video = self.owned_upload(user, body.video_upload_id, now)
        report = self.owned_upload(user, body.report_upload_id, now)
        if "question" in video or video["kind"] != "video" or report["kind"] != "report" or video["exam"] != report["exam"]:
            raise CodedHTTPException(400, "Choose the video and PDF for the same exam", "invalid_upload_pair")
        receipt = await self.commit_files(user, report, body.report_upload_id, video["key"], now, video=video)
        return SubmitExamResponse(**receipt.model_dump(), video_upload_id=body.video_upload_id)

    async def submit_question_exam(self, user: CurrentUser, body: SubmitQuestionExamRequest, now: datetime) -> SubmitQuestionExamResponse:
        report = self.owned_upload(user, body.report_upload_id, now)
        clips = [self.owned_upload(user, token, now, verified_question=True) for token in body.question_receipts]
        if report["kind"] != "report" or any("question" not in c or c["exam"] != report["exam"] for c in clips):
            raise CodedHTTPException(400, "Choose verified question videos and a PDF for the same exam", "invalid_upload_pair")
        ids = [c["question"] for c in clips]
        if len(set(ids)) != len(ids):
            raise CodedHTTPException(400, "Choose one video per question", "invalid_request")
        if sum(c["size"] for c in clips) > LIMITS["video"]:
            raise CodedHTTPException(413, "The question videos together exceed 500 MiB", "file_too_large")
        manifest = [{"question_id": c["question"], "key": c["key"]} for c in clips]
        digest = hashlib.sha256(json.dumps(manifest, separators=(",", ":")).encode()).hexdigest()
        identity = f"uploads/{report['exam']}/{user.id}/questions-{digest}"
        receipt = await self.commit_files(user, report, body.report_upload_id, identity, now, clips=manifest)
        return SubmitQuestionExamResponse(**receipt.model_dump(), question_ids=ids)

    async def commit_files(self, user: CurrentUser, report: dict, report_id: str, video_identity: str, now: datetime,
                           *, video: dict | None = None, clips: list[dict] | None = None) -> SubmissionConfirmation:
        repo = self.repository
        exam = report["exam"]
        rpc_args = {"question_videos": clips} if clips is not None else {}
        if not repo.recordings_bucket or not repo.reports_bucket:
            raise storage_unavailable()
        # An authorized replay is resolved before storage access and before the
        # deadline check. The RPC rechecks account, enrollment and roster.
        linked = await repo.finalize_submission(user.id, exam, video_identity, report["key"], **rpc_args)
        if linked is not None:
            return self.submission_receipt(user, report_id, exam, linked)
        await self.require_submission_eligibility(user, exam)
        prefix = f"submissions/{exam}/{user.id}/{uuid.uuid4()}/"
        video_final = prefix + ("video." + TYPES["video"][video["type"]] if video else "answers.mp4")
        report_final = prefix + "report.pdf"
        files = ([(video, repo.recordings_bucket, video_final)] if video else []) + [(report, repo.reports_bucket, report_final)]
        verified = [(c, bucket, key, self.check_submission_object(await repo.inspect_submission_object(bucket, c["key"], now), c))
                    for c, bucket, key in files]
        targets = [(bucket, key) for _, bucket, key in files]
        async def discard_unlinked():
            try:
                await repo.cleanup_submission_objects(targets)
            except Exception:
                pass
        try:
            for claims, bucket, final, info in verified:
                await repo.copy_submission_object(bucket, claims["key"], final, info, now)
                self.check_submission_object(await repo.inspect_submission_object(bucket, final, now), claims)
        except Exception:
            # No mutating RPC has run, so these unique targets cannot be linked.
            await discard_unlinked()
            raise
        # The report and all submitted media are immutable before this transaction
        # links the files and replaces the active attempt.
        try:
            linked = await repo.finalize_submission(user.id, exam, video_identity, report["key"], video_final, report_final, **rpc_args)
        except CodedHTTPException:
            # Fixed SQL contract errors are confirmed transaction rollbacks.
            await discard_unlinked()
            raise
        # A timeout/503 may hide a successful database commit: NEVER delete its
        # copies. Retry the same pair to recover the canonical receipt instead.
        if linked is None:
            raise HTTPException(503, "Submission confirmation could not be verified")
        receipt = self.submission_receipt(user, report_id, exam, linked)
        if receipt.replay:
            await discard_unlinked()  # another unique attempt committed first
        return receipt


def uploads_service(
    repository: Annotated[UploadsRepository, Depends(uploads_repository)],
) -> UploadsService:
    return UploadsService(repository)
