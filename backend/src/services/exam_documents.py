"""Task 6.3 upload workflow: authorize, store the PDF in R2, then record it."""

import logging
from typing import Annotated
from uuid import uuid4

from fastapi import Depends, HTTPException

from core.auth import CurrentUser
from repositories.exam_documents import (
    AttachmentWriteUncertain,
    DatabaseUnavailable,
    ExamAccess,
    ExamDocumentRepository,
    exam_document_repository,
)
from storage.exam_documents import ExamDocumentStorage, StorageUnavailable, exam_document_storage

logger = logging.getLogger(__name__)


class ExamDocumentService:
    def __init__(self, repository: ExamDocumentRepository, storage: ExamDocumentStorage):
        self.repository = repository
        self.storage = storage

    async def authorize(self, exam_id: int, user: CurrentUser) -> ExamAccess:
        try:
            return await self.repository.authorize(exam_id, user)
        except DatabaseUnavailable:
            raise HTTPException(503, "Database service unavailable") from None

    async def upload(self, access: ExamAccess, user: CurrentUser, filename: str, content: bytes):
        key = f"courses/{access.course_id}/exams/{access.exam_id}/documents/{uuid4()}.pdf"
        try:
            await self.storage.put(key, content, filename)
        except StorageUnavailable:
            # A timed-out put may nevertheless have stored an object. The key is
            # new and server-generated, so compensating deletion cannot erase an
            # existing attachment.
            await self._cleanup(key)
            raise HTTPException(503, "Exam document storage unavailable") from None
        try:
            return await self.repository.attach(access, user, key, filename, len(content))
        except AttachmentWriteUncertain:
            # Not a validation rejection. Neither claim failure nor delete a PDF
            # that an already-committed row might reference; don't retry blindly.
            logger.error("Exam document write outcome uncertain; operator reconciliation required")
            raise HTTPException(409, "Upload status uncertain; check the exam before retrying") from None
        except (DatabaseUnavailable, HTTPException) as error:
            await self._cleanup(key)
            if isinstance(error, HTTPException):
                raise error
            raise HTTPException(503, "Attachment was not saved") from None

    async def _cleanup(self, key: str):
        try:
            await self.storage.delete(key)
        except StorageUnavailable:
            # No filename, object key, token, credential, or DB error body in logs.
            logger.error("Exam document cleanup failed; operator reconciliation required")
            raise HTTPException(503, "Upload failed and storage cleanup requires attention") from None


def exam_document_service(
    repository: Annotated[ExamDocumentRepository, Depends(exam_document_repository)],
    storage: Annotated[ExamDocumentStorage, Depends(exam_document_storage)],
) -> ExamDocumentService:
    return ExamDocumentService(repository, storage)
