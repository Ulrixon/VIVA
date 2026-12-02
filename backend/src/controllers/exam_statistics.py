"""Task 17.2: GET /ExamStatistics, the class dashboard's statistics for one exam.

Contract: docs/api/exam-statistics-contract.md. Instructor and admin accounts
reach the SQL function, which requires an instructor enrollment in the exam's
course: an admin who teaches is enrolled as an instructor (Roles and Permissions §4).
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from controllers.submissions import bigint
from core.auth import CurrentUser, require_account_role
from schemas.submissions import ID_PATTERN
from services.exam_statistics import ExamStatisticsService, exam_statistics_service

router = APIRouter()
Instructor = Annotated[CurrentUser, Depends(require_account_role("instructor", "admin"))]
Service = Annotated[ExamStatisticsService, Depends(exam_statistics_service)]


@router.get("/ExamStatistics")
async def exam_statistics(
    exam_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: Instructor,
    service: Service,
):
    body = await service.read(user, bigint(exam_id, "Exam ID"))
    # Students' scores: never cache them in a browser or shared proxy.
    return JSONResponse(body, headers={"Cache-Control": "no-store"})
