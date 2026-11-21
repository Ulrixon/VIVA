"""Task 20.3: GET /GraderAgreement, score agreement per grader pair on an exam.

Contract: docs/api/grader-agreement-contract.md. Instructor accounts only; the
SQL function also requires an instructor enrollment in the exam's course.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from controllers.submissions import bigint
from core.auth import CurrentUser, require_account_role
from schemas.submissions import ID_PATTERN
from services.grader_agreement import GraderAgreementService, grader_agreement_service

router = APIRouter()
Instructor = Annotated[CurrentUser, Depends(require_account_role("instructor"))]
Service = Annotated[GraderAgreementService, Depends(grader_agreement_service)]


@router.get("/GraderAgreement")
async def grader_agreement(
    exam_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: Instructor,
    service: Service,
):
    body = await service.read(user, bigint(exam_id, "Exam ID"))
    # Graders' scores: never cache them in a browser or shared proxy.
    return JSONResponse(body, headers={"Cache-Control": "no-store"})
