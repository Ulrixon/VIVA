"""Task 19.2: draft summary routes (docs/api/draft-summary-contract.md).

- POST /StartDraftSummary and GET /DraftSummary: any signed-in account may call; viva_summary_start/status
  decide (a course instructor or the submission's primary TA, as for 19.3's review).
- POST /internal/summary/next and /result: the CS Launch grading worker only, with GRADING_WORKER_SECRET.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse

from controllers.body import read_body
from controllers.grading_jobs import MAX_RESULT_BYTES, User, worker_error
from controllers.submissions import bigint
from core.worker_auth import require_grading_worker
from repositories.grading_jobs import GradingJobFailed
from schemas.grading_jobs import StartReply, StartRequest, StatusReply, WorkerResult
from schemas.submissions import ID_PATTERN
from services.draft_summary import DraftSummaryService, draft_summary_service

router = APIRouter()
worker_router = APIRouter(prefix="/internal/summary", dependencies=[Depends(require_grading_worker)])
Service = Annotated[DraftSummaryService, Depends(draft_summary_service)]


@router.post("/StartDraftSummary", response_model=StartReply)
async def start_draft_summary(request: Request, user: User, service: Service, response: Response):
    # The token is checked (User) before the body is read.
    body = await read_body(request, StartRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.start(user, bigint(body.submission_id, "Submission ID"))


@router.get("/DraftSummary", response_model=StatusReply)
async def read_draft_summary(submission_id: Annotated[str, Query(pattern=ID_PATTERN)], user: User, service: Service, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await service.status(user, bigint(submission_id, "Submission ID"))


@worker_router.post("/next")
async def next_job(service: Service):
    try:
        job = await service.next_job()
    except GradingJobFailed as error:
        raise worker_error(error) from None
    if job is None:
        return Response(status_code=204)
    # The request holds grader comments and student lines: never cache it.
    return JSONResponse(job, headers={"Cache-Control": "no-store"})


@worker_router.post("/result")
async def save_result(request: Request, service: Service):
    body = await read_body(request, WorkerResult, MAX_RESULT_BYTES)
    try:
        return await service.result(bigint(body.job_id, "Job ID"), body.response, body.error)
    except GradingJobFailed as error:
        raise worker_error(error) from None
