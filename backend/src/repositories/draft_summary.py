"""Server-only PostgREST RPCs for draft summary jobs (schema section 36, task 19.2).

The same transport and worker error codes as repositories/grading_jobs.py, with section 36's functions and
messages. p_actor_id comes only from the verified token. Contract: docs/api/draft-summary-contract.md.
"""

from typing import Any

from fastapi import HTTPException, Request
from httpx import HTTPError

from core.errors import CodedHTTPException
from repositories.grading_jobs import GradingJobsRepository

# Database code -> (PostgREST status, detail, contract code or None).
CODES = {
    "PT401": (401, "Account is inactive or unavailable", None),
    "PT403": (403, "Draft summary is not permitted", None),
    "PT404": (404, "Submission not found", "submission_not_found"),
    "PT422": (422, "A positive submission ID is required", None),
}
PT409_MESSAGES = {"Grades for this exam are approved": "grades_locked", "Score every criterion first": "not_scored"}


class DraftSummaryRepository(GradingJobsRepository):
    async def start(self, actor_id: str, submission_id: str) -> Any:
        return await self._user("viva_summary_start", {"p_actor_id": actor_id, "p_submission_id": submission_id})

    async def status(self, actor_id: str, submission_id: str) -> Any:
        return await self._user("viva_summary_status", {"p_actor_id": actor_id, "p_submission_id": submission_id})

    async def claim(self, lease_seconds: int) -> dict | None:
        return await self._worker("viva_summary_claim", {"p_lease_seconds": lease_seconds}, nullable=True)

    async def payload(self, job_id: str) -> dict | None:
        return await self._worker("viva_summary_payload", {"p_job_id": job_id}, nullable=True)

    async def complete(self, job_id: str, text: str) -> dict:
        return await self._worker("viva_summary_complete", {"p_job_id": job_id, "p_text": text})

    async def fail(self, job_id: str, reason: str) -> dict:
        return await self._worker("viva_summary_fail", {"p_job_id": job_id, "p_reason": reason})

    async def _user(self, function: str, args: dict) -> Any:
        if not self.url or not self.key:
            raise HTTPException(503, "Summary service is not configured")
        unavailable = HTTPException(503, "Summary service unavailable")
        try:
            response = await self._post(function, args)
            data = response.json()
        except (HTTPError, ValueError):
            raise unavailable from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if code == "PT409" and response.status_code == 409 and data.get("message") in PT409_MESSAGES:
            raise CodedHTTPException(409, data["message"], PT409_MESSAGES[data["message"]])
        if isinstance(code, str) and code in CODES and response.status_code == CODES[code][0]:
            status, message, contract_code = CODES[code]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, message, contract_code, headers)
            raise HTTPException(status, message, headers)
        raise unavailable


def draft_summary_repository(request: Request) -> DraftSummaryRepository:
    return DraftSummaryRepository(request)
