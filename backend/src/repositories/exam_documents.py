"""Narrow PostgREST adapter for instructor attachments in the existing schema.

The schema keeps exam_documents deny-all under RLS. This trusted adapter uses
a server-only secret; route authorization is mandatory before any write.
"""

from dataclasses import dataclass

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.auth import CurrentUser


class DatabaseUnavailable(Exception):
    pass


class AttachmentWriteUncertain(DatabaseUnavailable):
    """Transport failed after a write may have committed; don't delete its PDF."""


@dataclass(frozen=True)
class ExamAccess:
    exam_id: int
    course_id: int


def _positive_id(value):
    if isinstance(value, bool):
        raise ValueError
    number = int(value)
    if str(number) != str(value) or not 0 < number <= 9223372036854775807:
        raise ValueError
    return number


class ExamDocumentRepository:
    def __init__(self, env):
        url = getattr(env, "SUPABASE_URL", None)
        key = getattr(env, "SUPABASE_SECRET_KEY", None) or getattr(
            env, "SUPABASE_SERVICE_ROLE_KEY", None
        )
        if not url or not key:
            raise DatabaseUnavailable("Backend database access is not configured")
        self.url = url.rstrip("/") + "/rest/v1"
        self.headers = {"apikey": key}
        # New secret keys aren't JWTs and belong only in apikey. Retain the
        # legacy service_role credential path used by the existing seed tools.
        if not key.startswith("sb_secret_"):
            self.headers["Authorization"] = f"Bearer {key}"

    async def _read(self, table, params):
        try:
            async with AsyncClient(timeout=5) as client:
                response = await client.get(
                    f"{self.url}/{table}", params=params, headers=self.headers
                )
            if response.status_code != 200:
                raise DatabaseUnavailable
            rows = response.json()
            if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
                raise DatabaseUnavailable
            return rows
        except (HTTPError, ValueError, TypeError, DatabaseUnavailable):
            raise DatabaseUnavailable("Database service unavailable") from None

    async def authorize(self, exam_id: int, user: CurrentUser) -> ExamAccess:
        profiles = await self._read(
            "users", {"id": f"eq.{user.id}", "select": "id,is_active", "limit": "1"}
        )
        if not profiles or profiles[0].get("is_active") is not True:
            raise HTTPException(401, "Account is inactive", {"WWW-Authenticate": "Bearer"})
        if profiles[0].get("id") != user.id:
            raise DatabaseUnavailable("Unexpected database response")
        exams = await self._read(
            "exams", {"id": f"eq.{exam_id}", "select": "id,course_id", "limit": "1"}
        )
        if not exams:
            raise HTTPException(404, "Exam not found")
        try:
            if _positive_id(exams[0]["id"]) != exam_id:
                raise ValueError
            course_id = _positive_id(exams[0]["course_id"])
        except (KeyError, ValueError, TypeError):
            raise DatabaseUnavailable("Unexpected database response") from None
        enrollments = await self._read(
            "enrollments",
            {
                "course_id": f"eq.{course_id}",
                "user_id": f"eq.{user.id}",
                "course_role": "eq.instructor",
                "select": "course_id,user_id,course_role",
                "limit": "1",
            },
        )
        if not enrollments:
            raise HTTPException(403, "Instructor access to this course is required")
        enrollment = enrollments[0]
        if (
            str(enrollment.get("course_id")) != str(course_id)
            or enrollment.get("user_id") != user.id
            or enrollment.get("course_role") != "instructor"
        ):
            raise HTTPException(403, "Instructor access to this course is required")
        return ExamAccess(exam_id, course_id)

    async def attach(self, access, user, key, filename, size):
        # Recheck activity/membership after upload, before the privileged write.
        latest = await self.authorize(access.exam_id, user)
        if latest != access:
            raise HTTPException(403, "Exam course changed during upload")
        payload = {
            "exam_id": access.exam_id,
            "r2_object_key": key,
            "file_name": filename,
            "content_type": "application/pdf",
            "size_bytes": size,
            "uploaded_by": user.id,
        }
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url}/exam_documents",
                    headers=self.headers | {"Prefer": "return=representation"},
                    json=payload,
                )
        except HTTPError:
            # A lost response does not prove the INSERT failed. Preserve the
            # object so a potentially committed attachment never points at a
            # deleted PDF; explicit reconciliation is required in this case.
            raise AttachmentWriteUncertain("Upload outcome could not be confirmed") from None
        if response.status_code not in (200, 201):
            # Gateway/server errors (including a timeout status) can arrive
            # after Postgres committed. Unexpected success/redirect statuses
            # are also not proof of rejection. Only explicit other 4xx replies
            # justify deleting the newly uploaded object.
            if not 400 <= response.status_code < 500 or response.status_code == 408:
                raise AttachmentWriteUncertain("Upload outcome could not be confirmed")
            raise DatabaseUnavailable("Attachment was not saved")
        try:
            rows = response.json()
            if not isinstance(rows, list) or len(rows) != 1:
                raise ValueError
            row = rows[0]
            row_id = _positive_id(row["id"])
            if any(row.get(name) != value for name, value in payload.items()):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            # A successful HTTP status may still mean the INSERT committed.
            raise AttachmentWriteUncertain("Upload outcome could not be confirmed") from None
        return {
            "id": str(row_id),
            "exam_id": str(access.exam_id),
            "r2_object_key": key,
            "file_name": filename,
            "content_type": "application/pdf",
            "size_bytes": size,
        }


def exam_document_repository(request: Request) -> ExamDocumentRepository:
    try:
        return ExamDocumentRepository(request.scope.get("env"))
    except DatabaseUnavailable:
        raise HTTPException(503, "Exam document service is not configured") from None
