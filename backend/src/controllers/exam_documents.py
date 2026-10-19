"""Task 6.3: instructor PDF uploads, separate from student submission uploads."""

from io import BytesIO
import re
from typing import Annotated
from urllib.parse import unquote

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from fastapi.responses import JSONResponse
from pypdf import PdfReader

from core.auth import CurrentUser, current_user
from services.exam_documents import ExamDocumentService, exam_document_service


MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
MAX_DOCUMENT_PAGES = 1000
router = APIRouter()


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


@router.post("/exams/{exam_id}/documents", status_code=201)
async def upload_exam_document(
    exam_id: Annotated[int, Path(gt=0, le=9223372036854775807)],
    request: Request,
    user: CurrentUser = Depends(current_user),
    service: ExamDocumentService = Depends(exam_document_service),
):
    access = await service.authorize(exam_id, user)
    filename = pdf_filename(request)
    content = await read_pdf(request)
    attachment = await service.upload(access, user, filename, content)
    return JSONResponse(attachment, status_code=201, headers={"Cache-Control": "no-store"})
