"""Task 6.3: instructor PDF uploads, separate from student submission uploads."""

from io import BytesIO
import logging
import re
from typing import Annotated
from urllib.parse import unquote
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from fastapi.responses import JSONResponse
from pypdf import PdfReader

from auth import CurrentUser, current_user
from database import AttachmentWriteUncertain, DatabaseUnavailable, ExamDocumentRepository
from storage import ExamDocumentStorage, StorageUnavailable


MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
MAX_DOCUMENT_PAGES = 1000
router = APIRouter()
logger = logging.getLogger(__name__)


def exam_repository(request: Request):
    try:
        return ExamDocumentRepository(request.scope.get("env"))
    except DatabaseUnavailable:
        raise HTTPException(503, "Exam document service is not configured") from None


def document_storage(request: Request):
    try:
        return ExamDocumentStorage(
            getattr(request.scope.get("env"), "EXAM_DOCUMENTS_BUCKET", None)
        )
    except StorageUnavailable:
        raise HTTPException(503, "Exam document storage is not configured") from None


def pdf_filename(request: Request):
    encoded = request.headers.get("x-filename", "")
    if not encoded or len(encoded) > 3072 or re.search(r"%(?![a-fA-F0-9]{2})", encoded):
        raise HTTPException(400, "A PDF filename is required")
    try:
        filename = unquote(encoded, encoding="utf-8", errors="strict")
    except UnicodeError:
        raise HTTPException(400, "Invalid filename") from None
    if (
        len(filename) > 255
        or filename != filename.strip()
        or any(ord(char) < 32 or ord(char) == 127 for char in filename)
        or "/" in filename
        or "\\" in filename
        or not filename.lower().endswith(".pdf")
        or filename.lower() == ".pdf"
    ):
        raise HTTPException(400, "Use a PDF filename without path or control characters")
    return filename


async def read_pdf(request: Request):
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/pdf":
        raise HTTPException(415, "Only application/pdf uploads are accepted")
    if request.headers.get("content-encoding", "identity").lower() != "identity":
        raise HTTPException(415, "Encoded uploads are not accepted")
    declared = request.headers.get("content-length")
    if declared is not None:
        if len(declared) > 20 or not declared.isascii() or not declared.isdigit():
            raise HTTPException(400, "Invalid Content-Length")
        if int(declared) > MAX_DOCUMENT_BYTES:
            raise HTTPException(413, "PDF must be 10 MiB or smaller")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_DOCUMENT_BYTES:
            raise HTTPException(413, "PDF must be 10 MiB or smaller")
        content.extend(chunk)
    if not content:
        raise HTTPException(400, "PDF must not be empty")
    if declared is not None and int(declared) != len(content):
        raise HTTPException(400, "Content-Length does not match the upload")
    if not re.match(rb"%PDF-(1\.[0-7]|2\.0)(?:\r|\n)", content):
        raise HTTPException(415, "Upload is not a PDF")
    try:
        # Don't extract text or render/decompress page content. A header alone
        # is not validation: reject truncated/forged PDFs and encrypted files.
        reader = PdfReader(BytesIO(content), strict=True)
        if reader.is_encrypted or not 0 < len(reader.pages) <= MAX_DOCUMENT_PAGES:
            raise ValueError
    except Exception:
        raise HTTPException(415, "Use a readable, unencrypted PDF with 1–1000 pages") from None
    return bytes(content)


async def cleanup(storage, key):
    try:
        await storage.delete(key)
    except StorageUnavailable:
        # No filename, object key, token, credential, or DB error body in logs.
        logger.error("Exam document cleanup failed; operator reconciliation required")
        raise HTTPException(503, "Upload failed and storage cleanup requires attention") from None


@router.post("/exams/{exam_id}/documents", status_code=201)
async def upload_exam_document(
    exam_id: Annotated[int, Path(gt=0, le=9223372036854775807)],
    request: Request,
    user: CurrentUser = Depends(current_user),
    repository=Depends(exam_repository),
    storage=Depends(document_storage),
):
    try:
        access = await repository.authorize(exam_id, user)
    except DatabaseUnavailable:
        raise HTTPException(503, "Database service unavailable") from None
    filename = pdf_filename(request)
    content = await read_pdf(request)
    key = f"courses/{access.course_id}/exams/{exam_id}/documents/{uuid4()}.pdf"
    try:
        await storage.put(key, content, filename)
    except StorageUnavailable:
        # A timed-out put may nevertheless have stored an object. The key is
        # new and server-generated, so compensating deletion cannot erase an
        # existing attachment.
        await cleanup(storage, key)
        raise HTTPException(503, "Exam document storage unavailable") from None
    try:
        attachment = await repository.attach(access, user, key, filename, len(content))
    except AttachmentWriteUncertain:
        # Not a validation rejection. Neither claim failure nor delete a PDF
        # that an already-committed row might reference; don't retry blindly.
        logger.error("Exam document write outcome uncertain; operator reconciliation required")
        raise HTTPException(409, "Upload status uncertain; check the exam before retrying") from None
    except (DatabaseUnavailable, HTTPException) as error:
        await cleanup(storage, key)
        if isinstance(error, HTTPException):
            raise error
        raise HTTPException(503, "Attachment was not saved") from None
    return JSONResponse(attachment, status_code=201, headers={"Cache-Control": "no-store"})
