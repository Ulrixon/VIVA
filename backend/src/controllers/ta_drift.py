"""Task 20.6: GET /TaDrift, each TA's average per criterion against the course instructors'.

Contract: docs/api/ta-drift-contract.md. Any account role reaches the SQL
function, which allows the course's instructors (every TA) and TAs (only
themselves); a TA's account role may be student or instructor.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from schemas.submissions import ID_PATTERN
from services.ta_drift import TaDriftService, ta_drift_service

router = APIRouter()
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[TaDriftService, Depends(ta_drift_service)]


@router.get("/TaDrift")
async def ta_drift(
    exam_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
):
    body = await service.read(user, bigint(exam_id, "Exam ID"))
    # Grading statistics: never cache them in a browser or shared proxy.
    return JSONResponse(body, headers={"Cache-Control": "no-store"})
