"""Task 8.3: GET /Exams, the published exams a student is rostered for, and
GET /StudentExam, one exam's instructions and question prompts for the
Take Your Oral Exam page."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from controllers.submissions import bigint
from core.auth import CurrentUser, require_account_role
from schemas.student_exams import StudentExamContent, StudentExamDetail, StudentExamList
from schemas.submissions import ID_PATTERN
from services.student_exams import (StudentExamDetailsService, StudentExamsService,
                                    student_exam_details_service, student_exams_service)

router = APIRouter()
Student = Annotated[CurrentUser, Depends(require_account_role("student"))]
Service = Annotated[StudentExamsService, Depends(student_exams_service)]


@router.get("/Exams", response_model=StudentExamList)
async def list_student_exams(user: Student, service: Service, response: Response):
    # Per-student data: never cache it in a browser or shared proxy.
    response.headers["Cache-Control"] = "no-store"
    return await service.list_exams(user)


@router.get("/StudentExam", response_model=StudentExamContent)
async def read_student_exam(
    exam_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: Student,
    service: Service,
    response: Response,
):
    response.headers["Cache-Control"] = "no-store"
    return await service.read_exam(user, bigint(exam_id, "Exam ID"))


@router.get("/StudentExamSubmission", response_model=StudentExamDetail)
async def read_student_exam_submission(
    exam_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: Student,
    service: Annotated[StudentExamDetailsService, Depends(student_exam_details_service)],
    response: Response,
):
    response.headers["Cache-Control"] = "no-store"
    return await service.load(user, int(bigint(exam_id, "Exam ID")))
