"""Task 8.3: GET /Exams, the published exams a student is rostered for."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from core.auth import CurrentUser, require_account_role
from schemas.student_exams import StudentExamDetail, StudentExamList
from services.student_exams import StudentExamDetailsService, StudentExamsService, student_exam_details_service, student_exams_service

router = APIRouter()
Student = Annotated[CurrentUser, Depends(require_account_role("student"))]
Service = Annotated[StudentExamsService, Depends(student_exams_service)]


@router.get("/Exams", response_model=StudentExamList)
async def list_student_exams(user: Student, service: Service, response: Response):
    # Per-student data: never cache it in a browser or shared proxy.
    response.headers["Cache-Control"] = "no-store"
    return await service.list_exams(user)


@router.get("/StudentExam", response_model=StudentExamDetail)
async def read_student_exam(
    user: Student, response: Response,
    service: Annotated[StudentExamDetailsService, Depends(student_exam_details_service)],
    exam_id: Annotated[str, Query(pattern=r"^[1-9][0-9]{0,18}$")],
):
    if int(exam_id) > 2**63 - 1:
        raise HTTPException(400, "Use a valid exam ID")
    response.headers["Cache-Control"] = "no-store"
    return await service.load(user, int(exam_id))
