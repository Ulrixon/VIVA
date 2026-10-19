"""Roster operations: map each call to its RPC and shape the contract's errors.

Access checks, row checks and writes live in viva_roster_read/viva_roster_write;
the actor ID comes only from the verified auth dependency.
"""

from typing import Annotated, Any

from fastapi import Depends, HTTPException

from core.auth import CurrentUser
# shortcut: a roster 503 says "Exam settings service unavailable"; rename when the repository is generalized.
from repositories.exam_settings import ExamSettingsRepository, exam_settings_repository
from schemas.student_list import Roster, StudentListUpdate, StudentListUpload, UpdateResult, UploadResult
from services.exam_settings import checked


class RosterError(HTTPException):
    """An HTTP error whose body carries a contract `code` beside `detail`."""

    def __init__(self, status_code: int, detail: str, code: str, **extra: Any):
        super().__init__(status_code, detail)
        self.code = code
        self.extra = extra


class StudentListService:
    def __init__(self, repository: ExamSettingsRepository):
        self.repository = repository

    async def rpc(self, name: str, payload: dict[str, Any]) -> Any:
        try:
            data = await self.repository.rpc(name, payload)
        except HTTPException as error:
            if error.status_code == 404:
                raise RosterError(404, "Exam not found", "exam_not_found") from None
            if error.status_code == 409:
                raise RosterError(409, "Roster changed; reload before saving your changes", "roster_changed") from None
            raise
        if isinstance(data, dict) and "errors" in data:
            raise RosterError(422, "Some roster entries are invalid", "invalid_rows", errors=data["errors"])
        return data

    async def read(self, exam_id: str, user: CurrentUser) -> Roster:
        return checked(await self.rpc("viva_roster_read", {"p_exam_id": exam_id, "p_actor_id": user.id}), Roster)

    async def upload(self, body: StudentListUpload, user: CurrentUser) -> UploadResult:
        data = await self.rpc("viva_roster_write", {
            "p_exam_id": body.exam_id, "p_actor_id": user.id,
            "p_add": [student.email for student in body.students], "p_remove": [], "p_expected_revision": None,
        })
        if isinstance(data, dict):
            data.pop("removed", None)
        return checked(data, UploadResult)

    async def update(self, body: StudentListUpdate, user: CurrentUser) -> UpdateResult:
        return checked(await self.rpc("viva_roster_write", {
            "p_exam_id": body.exam_id, "p_actor_id": user.id,
            "p_add": [student.email for student in body.add], "p_remove": body.remove,
            "p_expected_revision": body.expected_revision,
        }), UpdateResult)


def student_list_service(
    repository: Annotated[ExamSettingsRepository, Depends(exam_settings_repository)],
) -> StudentListService:
    return StudentListService(repository)
