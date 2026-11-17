"""Roster API (tasks 7.3, 7.4): docs/api/student-list-contract.md."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from controllers.exam_settings import postgres_id
from controllers.body import read_body
from core.auth import CurrentUser, current_user
from schemas.student_list import ID_PATTERN, Roster, StudentListUpdate, StudentListUpload, UpdateResult, UploadResult
from services.student_list import StudentListService, student_list_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[StudentListService, Depends(student_list_service)]
# Matches the client's own cap on a serialized 1,000-row roster (frontend studentListUploadState.ts).
MAX_ROSTER_BYTES = 3 * 1024 * 1024


@router.get("/StudentList", response_model=Roster)
async def read_roster(exam_id: Annotated[str, Query(pattern=ID_PATTERN)], user: User, service: Service, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await service.read(postgres_id(exam_id), user)


@router.post("/UploadStudentList", response_model=UploadResult)
async def upload_roster(user: User, service: Service, request: Request, response: Response):
    body = await read_body(request, StudentListUpload, MAX_ROSTER_BYTES)
    postgres_id(body.exam_id)
    response.headers["Cache-Control"] = "no-store"
    return await service.upload(body, user)


@router.put("/UpdateStudentList", response_model=UpdateResult)
async def update_roster(user: User, service: Service, request: Request, response: Response):
    body = await read_body(request, StudentListUpdate, MAX_ROSTER_BYTES)
    postgres_id(body.exam_id)
    response.headers["Cache-Control"] = "no-store"
    return await service.update(body, user)
