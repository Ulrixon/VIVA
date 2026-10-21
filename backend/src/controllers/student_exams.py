"""Task 8.3: GET /Exams, the published exams a student is rostered for."""

from typing import Annotated

from fastapi import APIRouter, Depends, Response

from core.auth import CurrentUser, require_account_role
from schemas.student_exams import StudentExamList
from services.student_exams import StudentExamsService, student_exams_service

router = APIRouter()
Student = Annotated[CurrentUser, Depends(require_account_role("student"))]
Service = Annotated[StudentExamsService, Depends(student_exams_service)]


@router.get("/Exams", response_model=StudentExamList)
async def list_student_exams(user: Student, service: Service, response: Response):
    # Per-student data: never cache it in a browser or shared proxy.
    response.headers["Cache-Control"] = "no-store"
    return await service.list_exams(user)
