"""Task 15.2: GET /ExportGrades, approved grades as a Canvas gradebook CSV.

Contract: docs/api/grade-export-contract.md. Instructor accounts only; the
SQL function also requires an instructor enrollment in the exam's course.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from controllers.submissions import bigint
from core.auth import CurrentUser, require_account_role
from schemas.submissions import ID_PATTERN
from services.grade_export import ExportFormat, GradeExportService, grade_export_service

router = APIRouter()
Instructor = Annotated[CurrentUser, Depends(require_account_role("instructor"))]
Service = Annotated[GradeExportService, Depends(grade_export_service)]


@router.get("/ExportGrades", response_class=Response, responses={200: {"content": {"text/csv": {}}}})
async def export_grades(
    exam_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: Instructor,
    service: Service,
    format: Annotated[ExportFormat, Query()] = "canvas",
):
    text, filename = await service.export(user, bigint(exam_id, "Exam ID"), format)
    return Response(text, media_type="text/csv; charset=utf-8", headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
        # Every student's grade: never cache it in a browser or shared proxy.
        "Cache-Control": "no-store",
    })
