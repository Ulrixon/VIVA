"""Task 9.3: POST /UploadUrl, a presigned R2 PUT for a student's exam upload."""

import json
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ValidationError

from core.auth import CurrentUser, require_account_role
from core.errors import CodedHTTPException
from schemas.uploads import (
    CompleteUploadRequest, CompleteUploadResponse, SubmitExamRequest, SubmitExamResponse,
    UploadUrlRequest, UploadUrlResponse, VerifyUploadRequest, VerifyUploadResponse, SubmitQuestionExamRequest, SubmitQuestionExamResponse,
)
from services.uploads import UploadsService, uploads_service

MAX_BODY_BYTES = 4096
router = APIRouter()
Student = Annotated[CurrentUser, Depends(require_account_role("student"))]
Service = Annotated[UploadsService, Depends(uploads_service)]


def invalid(field: str | None = None) -> CodedHTTPException:
    extra = {"details": {"field": field}} if field else {}
    return CodedHTTPException(400, "Invalid request", "invalid_request", **extra)


async def read_request[T: BaseModel](request: Request, model: type[T], max_bytes: int = MAX_BODY_BYTES) -> T:
    # Read the body here rather than as a FastAPI body parameter, so the token
    # and role are checked first and errors use the contract's 400 envelope.
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise invalid()
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > max_bytes:
            raise HTTPException(413, "Request body is too large")
        content.extend(chunk)
    try:
        data = json.loads(content)
    except ValueError:
        raise invalid() from None
    try:
        return model.model_validate(data)
    except ValidationError as error:
        loc = error.errors(include_url=False, include_input=False)[0]["loc"]
        raise invalid(str(loc[0]) if loc else None) from None


@router.post("/UploadUrl", response_model=UploadUrlResponse)
async def create_upload_url(request: Request, user: Student, service: Service, response: Response):
    body = await read_request(request, UploadUrlRequest)
    # The signed URL is a secret for its lifetime: never cache it.
    response.headers["Cache-Control"] = "no-store"
    return await service.create_upload_url(user, body, datetime.now(timezone.utc))


@router.post("/CompleteUpload", response_model=CompleteUploadResponse)
async def complete_upload(request: Request, user: Student, service: Service):
    body = await read_request(request, CompleteUploadRequest)
    return await service.complete_upload(user, body, datetime.now(timezone.utc))


@router.post("/VerifyUpload", response_model=VerifyUploadResponse, response_model_exclude_none=True)
async def verify_upload(request: Request, user: Student, service: Service, response: Response):
    body = await read_request(request, VerifyUploadRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.verify_upload(user, body, datetime.now(timezone.utc))


@router.post("/SubmitExam", response_model=SubmitExamResponse)
async def submit_exam(request: Request, user: Student, service: Service, response: Response):
    body = await read_request(request, SubmitExamRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.submit_exam(user, body, datetime.now(timezone.utc))


@router.post("/SubmitQuestionExam", response_model=SubmitQuestionExamResponse)
async def submit_question_exam(request: Request, user: Student, service: Service, response: Response):
    body = await read_request(request, SubmitQuestionExamRequest, max_bytes=1024 * 1024)
    response.headers["Cache-Control"] = "no-store"
    return await service.submit_question_exam(user, body, datetime.now(timezone.utc))
