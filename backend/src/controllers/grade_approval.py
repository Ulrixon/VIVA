"""Task 12.4: GET /GradeApproval and POST /ApproveGrades.

Contract: docs/api/grade-approval-contract.md. Instructor accounts only; the
SQL functions also require an instructor enrollment in the exam's course.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from controllers.body import read_body
from controllers.submissions import bigint
from core.auth import CurrentUser, require_account_role
from schemas.grade_approval import ApproveRequest, GradeApproval
from schemas.submissions import ID_PATTERN
from services.grade_approval import GradeApprovalService, grade_approval_service

router = APIRouter()
Instructor = Annotated[CurrentUser, Depends(require_account_role("instructor"))]
Service = Annotated[GradeApprovalService, Depends(grade_approval_service)]


@router.get("/GradeApproval", response_model=GradeApproval)
async def read_grade_approval(exam_id: Annotated[str, Query(pattern=ID_PATTERN)], user: Instructor, service: Service,
                              response: Response):
    response.headers["Cache-Control"] = "no-store"  # every student's total
    return await service.read(user, bigint(exam_id, "Exam ID"))


@router.post("/ApproveGrades", response_model=GradeApproval)
async def approve_grades(request: Request, user: Instructor, service: Service, response: Response):
    # The token and role are checked (Instructor) before the body is read.
    body = await read_body(request, ApproveRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.approve(user, body.exam_id)
