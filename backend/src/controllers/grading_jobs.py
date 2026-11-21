"""Task 13.2 slice B: preliminary grading routes (docs/api/grading-jobs-contract.md).

- POST /StartPreliminaryGrading and GET /PreliminaryGrading: any signed-in account may call;
  viva_grading_start/status decide (course instructor, or a TA assigned to the submission or exam).
- POST /internal/grading/next and /result: the CS Launch grading worker only, with
  GRADING_WORKER_SECRET (services/grader/worker.py). A 4xx tells the worker not to retry.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse

from controllers.body import read_body
from controllers.submissions import bigint
from core.auth import CurrentUser, current_user
from core.errors import CodedHTTPException
from core.worker_auth import require_grading_worker
from repositories.grading_jobs import GradingJobFailed
from schemas.grading_jobs import StartReply, StartRequest, StatusReply, WorkerResult
from schemas.submissions import ID_PATTERN
from services.grading_jobs import GradingJobsService, grading_jobs_service

# ARC's reply is posted back unchanged; 13.1 caps the prompt at 200,000 characters, and the reply is smaller.
MAX_RESULT_BYTES = 1024 * 1024
WORKER_ERRORS = {
    "job_not_found": (404, "Grading job not found"),
    "job_not_running": (409, "Grading job is not running"),
    "invalid_suggestions": (422, "Suggestions are invalid for this submission"),
}

router = APIRouter()
worker_router = APIRouter(prefix="/internal/grading", dependencies=[Depends(require_grading_worker)])
User = Annotated[CurrentUser, Depends(current_user)]
Service = Annotated[GradingJobsService, Depends(grading_jobs_service)]


def worker_error(error: GradingJobFailed) -> CodedHTTPException:
    status, detail = WORKER_ERRORS.get(error.code, (503, "Grading storage is unavailable"))
    code = error.code if error.code in WORKER_ERRORS else "grading_unavailable"
    return CodedHTTPException(status, detail, code)


@router.post("/StartPreliminaryGrading", response_model=StartReply)
async def start_preliminary_grading(request: Request, user: User, service: Service, response: Response):
    # The token is checked (User) before the body is read.
    body = await read_body(request, StartRequest)
    response.headers["Cache-Control"] = "no-store"
    return await service.start(user, bigint(body.submission_id, "Submission ID"))


@router.get("/PreliminaryGrading", response_model=StatusReply)
async def read_preliminary_grading(
    submission_id: Annotated[str, Query(pattern=ID_PATTERN)],
    user: User,
    service: Service,
    response: Response,
):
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
    # The request holds a student's transcript: never cache it.
    return JSONResponse(job, headers={"Cache-Control": "no-store"})


@worker_router.post("/result")
async def save_result(request: Request, service: Service):
    body = await read_body(request, WorkerResult, MAX_RESULT_BYTES)
    try:
        return await service.result(bigint(body.job_id, "Job ID"), body.response, body.error)
    except GradingJobFailed as error:
        raise worker_error(error) from None
