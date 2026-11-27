"""Server-only data access for POST /UploadUrl and POST /CompleteUpload (tasks 9.3, 9.4; schema sections 17, 19, 25)."""

from datetime import datetime
from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException
from storage.presign import presign_url, r2_object_url
from storage.submission_objects import SubmissionObject, copy_final_object, inspect_object

# viva_upload_complete and viva_report_attach raise these fixed messages (schema sections 19, 25);
# each is also the contract code.
COMPLETE_ERRORS = {
    403: {"not_course_student": "You are not a student in this course", "not_rostered": "You are not on this exam's roster",
          "not_owner": "This upload belongs to another user", "exam_not_published": "This exam is not published",
          "exam_closed": "The deadline for this exam has passed"},
    404: {"exam_not_found": "Exam not found"},
    409: {"resubmission_not_allowed": "This exam allows one attempt",
          "question_set_changed": "The saved questions changed. Reopen the exam and review your answers.",
          "submission_upload_conflict": "This video is already submitted with a different report. Start a new attempt.",
          "submission_required": "Upload your video before your report",
          "grades_locked": "Grades for this exam are approved"},
}


class UploadsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Upload service is not configured")
        # Missing R2 settings surface later as 503 storage_unavailable.
        self.account_id = getattr(env, "R2_ACCOUNT_ID", None)
        self.recordings_bucket = getattr(env, "R2_RECORDINGS_BUCKET", None)
        self.reports_bucket = getattr(env, "R2_REPORTS_BUCKET", None)
        self.access_key_id = getattr(env, "R2_ACCESS_KEY_ID", None)
        self.secret_access_key = getattr(env, "R2_SECRET_ACCESS_KEY", None)
        self.upload_token_secret = getattr(env, "UPLOAD_TOKEN_SECRET", None)
        self.cleanup_buckets = {
            self.recordings_bucket: getattr(env, "RECORDINGS_BUCKET", None),
            self.reports_bucket: getattr(env, "EXAM_DOCUMENTS_BUCKET", None),
        }

    async def eligibility(self, actor_id: str, exam_id: int) -> dict[str, Any]:
        # p_actor_id comes only from the verified token.
        unavailable = HTTPException(503, "Upload service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/viva_upload_eligibility",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json={"p_actor_id": actor_id, "p_exam_id": exam_id},
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise unavailable from None
        if response.status_code == 200 and isinstance(data, dict):
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if code == "PT401" and response.status_code == 401:
            raise HTTPException(401, "Account is inactive or unavailable", {"WWW-Authenticate": "Bearer"})
        raise unavailable

    async def question_exists(self, exam_id: int, question_id: str) -> bool:
        unavailable = HTTPException(503, "Exam questions are unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                reply = await client.get(f"{self.url.rstrip('/')}/rest/v1/questions",
                                         headers={"apikey": self.key},
                                         params={"select": "id", "exam_id": f"eq.{exam_id}", "id": f"eq.{question_id}", "limit": "1"})
            if reply.status_code == 200:
                rows = reply.json()
                if rows == []:
                    return False
                if isinstance(rows, list) and len(rows) == 1 and isinstance(rows[0], dict) and str(rows[0].get("id")) == question_id:
                    return True
        except (HTTPError, ValueError):
            pass
        raise unavailable

    async def complete_video(self, actor_id: str, exam_id: int, key: str) -> dict[str, Any]:
        # p_actor_id comes from the verified session; exam and key from the signed upload token.
        return await self._complete("viva_upload_complete", {"p_actor_id": actor_id, "p_exam_id": exam_id, "p_video_r2_key": key})

    async def complete_report(self, actor_id: str, exam_id: int, key: str) -> dict[str, Any]:
        # Links the report to the student's active submission (schema section 25).
        return await self._complete("viva_report_attach", {"p_actor_id": actor_id, "p_exam_id": exam_id, "p_report_r2_key": key})

    async def _complete(self, function: str, args: dict[str, Any]) -> dict[str, Any]:
        unavailable = HTTPException(503, "Upload service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{function}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=args,
                )
        except HTTPError:
            # The link may have committed; a retry replays it instead of duplicating.
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise unavailable from None
        if response.status_code == 200 and isinstance(data, dict):
            return data
        # Do not echo database messages beyond the fixed contract codes.
        code = data.get("code") if isinstance(data, dict) else None
        message = data.get("message") if isinstance(data, dict) else None
        if code == "PT401" and response.status_code == 401:
            raise HTTPException(401, "Account is inactive or unavailable", {"WWW-Authenticate": "Bearer"})
        if isinstance(code, str) and code == f"PT{response.status_code}" and isinstance(message, str):
            detail = COMPLETE_ERRORS.get(response.status_code, {}).get(message)
            if detail:
                raise CodedHTTPException(response.status_code, detail, message)
        raise unavailable

    async def head_object(self, bucket: str, key: str, now: datetime) -> tuple[int, str] | None:
        # The R2 object's real size and type; None if it does not exist.
        # A one-byte ranged GET, not a HEAD: httpx on Python Workers fails on any reply
        # without a body ('JsNull' object has no attribute 'getReader'), seen on hosted 2026-11-06.
        unavailable = CodedHTTPException(503, "Upload storage is unavailable", "storage_unavailable")
        if not (self.account_id and self.access_key_id and self.secret_access_key):
            raise unavailable
        url = presign_url(
            "GET", r2_object_url(self.account_id, bucket, key),
            access_key_id=self.access_key_id, secret_access_key=self.secret_access_key,
            expires_in=60, now=now.replace(microsecond=0),
        )
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.get(url, headers={"Range": "bytes=0-0"})
        except HTTPError:
            raise unavailable from None
        if response.status_code == 404:
            return None
        content_type = response.headers.get("content-type", "")
        if response.status_code == 416:  # an empty object has no byte 0
            return 0, content_type
        try:
            # "bytes 0-0/<size>"
            unit_range, total = response.headers["content-range"].split("/")
            size = int(total)
            if response.status_code == 206 and unit_range.startswith("bytes ") and size >= 0:
                return size, content_type
        except (KeyError, ValueError):
            pass
        raise unavailable

    async def inspect_submission_object(self, bucket: str, key: str, now: datetime) -> SubmissionObject | None:
        return await inspect_object(self, bucket, key, now)

    async def copy_submission_object(self, bucket: str, source_key: str, final_key: str, source: SubmissionObject, now: datetime) -> None:
        await copy_final_object(self, bucket, source_key, final_key, source, now)

    async def cleanup_submission_objects(self, targets: list[tuple[str, str]]) -> None:
        # Only caller-generated, known-unlinked final keys are eligible. Native
        # R2 bindings avoid the Python Workers/httpx bodyless DELETE bug.
        for bucket, key in targets:
            binding = self.cleanup_buckets.get(bucket)
            if binding is None or not key.startswith("submissions/"):
                continue
            try:
                await binding.delete(key)
            except Exception:
                pass  # Retain data and the original failure; operator cleanup is a fallback.

    async def finalize_submission(self, actor_id: str, exam_id: int, video_upload_key: str, report_upload_key: str,
                                  video_final_key: str | None = None, report_final_key: str | None = None,
                                  *, question_videos: list[dict] | None = None) -> dict[str, Any] | None:
        """No final keys means authorized replay lookup only; both final keys atomically link a new pair."""
        unavailable = HTTPException(503, "Submission confirmation is unavailable")
        payload = {"p_actor_id": actor_id, "p_exam_id": exam_id,
                   "p_video_upload_key": video_upload_key, "p_report_upload_key": report_upload_key,
                   "p_video_final_key": video_final_key, "p_report_final_key": report_final_key}
        rpc = "viva_submit_exam"
        if question_videos is not None:
            rpc = "viva_submit_question_exam"
            payload["p_clips"] = question_videos
        try:
            async with AsyncClient(timeout=15) as client:
                response = await client.post(f"{self.url.rstrip('/')}/rest/v1/rpc/{rpc}",
                                             headers={"apikey": self.key, "Content-Type": "application/json"}, json=payload)
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise unavailable from None
        if response.status_code == 200 and isinstance(data, dict):
            return None if data == {"found": False} else data
        code = data.get("code") if isinstance(data, dict) else None
        message = data.get("message") if isinstance(data, dict) else None
        if code == "PT401" and response.status_code == 401:
            raise HTTPException(401, "Account is inactive or unavailable", {"WWW-Authenticate": "Bearer"})
        if isinstance(code, str) and code == f"PT{response.status_code}" and isinstance(message, str):
            detail = COMPLETE_ERRORS.get(response.status_code, {}).get(message)
            if detail:
                raise CodedHTTPException(response.status_code, detail, message)
        raise unavailable


def uploads_repository(request: Request) -> UploadsRepository:
    return UploadsRepository(request)
