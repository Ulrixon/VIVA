"""Task 6.4: create (POST /UploadAssignment), change (PUT /UpdateAssignment) and read for editing
(GET /exams/{exam_id}/content) an exam."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse

from controllers.body import read_body
from controllers.exam_settings import ExamId, postgres_id
from core.auth import CurrentUser, require_account_role
from schemas.exams import ExamCreate, ExamContent, ExamUpdate
from services.exams import ExamsService, exams_service

router = APIRouter()
Instructor = Annotated[CurrentUser, Depends(require_account_role("instructor"))]
Service = Annotated[ExamsService, Depends(exams_service)]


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

