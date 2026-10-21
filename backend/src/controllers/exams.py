"""Task 6.4: create (POST /UploadAssignment), change (PUT /UpdateAssignment) and read for editing
(GET /exams/{exam_id}/content) an exam."""

import json
from typing import Annotated, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from controllers.exam_settings import ExamId, postgres_id
from core.auth import CurrentUser, require_account_role
from schemas.exams import ExamCreate, ExamContent, ExamUpdate
from services.exams import ExamsService, exams_service

MAX_BODY_BYTES = 256 * 1024
Body = TypeVar("Body", bound=BaseModel)
router = APIRouter()
Instructor = Annotated[CurrentUser, Depends(require_account_role("instructor"))]
Service = Annotated[ExamsService, Depends(exams_service)]


async def read_body(request: Request, model: type[Body]) -> Body:
    # Read the body here rather than as a FastAPI body parameter, so the token
    # and role are checked before an oversized or malformed body is parsed.
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise HTTPException(415, "Use application/json")
    declared = request.headers.get("content-length")
    if declared is not None and declared.isascii() and declared.isdigit() and int(declared) > MAX_BODY_BYTES:
        raise HTTPException(413, "Request body is too large")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_BODY_BYTES:
            raise HTTPException(413, "Request body is too large")
        content.extend(chunk)
    try:
        data = json.loads(content)
    except ValueError:
        raise HTTPException(422, "Request body is not valid JSON") from None
    try:
        body = model.model_validate(data)
    except ValidationError as error:
        # Same list format as FastAPI's own body validation, without echoing
        # the rejected input (it may be text that can't be encoded).
        raise RequestValidationError([
            {**item, "loc": ("body", *item["loc"])}
            for item in error.errors(include_url=False, include_context=False, include_input=False)
        ]) from None
    problem = body.cross_field_error()
    if problem:
        raise HTTPException(422, problem)
    return body


@router.post("/UploadAssignment", status_code=201, response_model=ExamContent)
async def upload_assignment(user: Instructor, service: Service, request: Request):
    exam = await read_body(request, ExamCreate)
    created = await service.create(exam, user)
    return JSONResponse(
        created.model_dump(mode="json"), status_code=201,
        headers={"Location": f"/exams/{created.exam_id}", "Cache-Control": "no-store"},
    )


@router.put("/UpdateAssignment", response_model=ExamContent)
async def update_assignment(user: Instructor, service: Service, request: Request):
    changes = await read_body(request, ExamUpdate)
    updated = await service.update(changes, user)
    return JSONResponse(updated.model_dump(mode="json"), headers={"Cache-Control": "no-store"})


@router.get("/exams/{exam_id}/content", response_model=ExamContent)
async def read_exam_content(exam_id: ExamId, user: Instructor, service: Service, response: Response):
    # Includes sample answers: course instructors only.
    response.headers["Cache-Control"] = "no-store"
    return await service.read_content(postgres_id(exam_id), user)

