"""Task 19.2: a grader's start and status, and the grading worker's next and result steps for draft summaries.
The worker only calls ARC; this side builds the request, adds the draft total and checks the reply (llm/summary.py).
"""

from typing import Annotated

from fastapi import Depends

from llm.summary import SummaryRejected, build_summary_request, check_summary_reply, draft_text
from repositories.draft_summary import DraftSummaryRepository, draft_summary_repository
from repositories.grading_jobs import GradingJobFailed
from services.grading_jobs import LEASE_SECONDS, GradingJobsService, outcome


def _criteria(payload: dict) -> list[dict]:
    criteria = payload.get("criteria")
    if not isinstance(criteria, list) or not criteria or not all(isinstance(c, dict) for c in criteria):
        raise GradingJobFailed("unavailable")
    return criteria


class DraftSummaryService(GradingJobsService):
    repository: DraftSummaryRepository

    async def next_job(self) -> dict | None:
        while (payload := await self.repository.claim(LEASE_SECONDS)) is not None:
            try:
                return {"job_id": payload["job_id"], "request": build_summary_request(_criteria(payload))}
            except SummaryRejected as rejected:  # a score was removed after the start
                await self.repository.fail(payload["job_id"], rejected.args[0])
            except (KeyError, TypeError, ValueError, ArithmeticError):
                raise GradingJobFailed("unavailable") from None
        return None

    async def result(self, job_id: str, response: dict | None, error: str | None) -> dict:
        if error is not None:
            return outcome(await self.repository.fail(job_id, error))
        # Read again now: the total uses the scores as saved when ARC answered.
        payload = await self.repository.payload(job_id)
        if payload is None:
            raise GradingJobFailed("job_not_found")
        if payload.get("state") == "done":
            return {"saved": False, "state": "done"}  # a replay
        if payload.get("state") != "running":
            raise GradingJobFailed("job_not_running")
        try:
            text = draft_text(_criteria(payload), check_summary_reply(response))
        except SummaryRejected as rejected:
            return outcome(await self.repository.fail(job_id, rejected.args[0]))
        except (KeyError, TypeError, ValueError, ArithmeticError):
            raise GradingJobFailed("unavailable") from None
        return outcome(await self.repository.complete(job_id, text))


def draft_summary_service(repository: Annotated[DraftSummaryRepository, Depends(draft_summary_repository)]) -> DraftSummaryService:
    return DraftSummaryService(repository)
