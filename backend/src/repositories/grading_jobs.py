"""Server-only PostgREST RPCs for preliminary grading jobs (schema section 29, task 13.2 slice B).

- viva_grading_start / viva_grading_status: a grader's calls; p_actor_id only from the verified token.
- viva_grading_claim / viva_grading_payload / viva_grading_complete / viva_grading_fail: the
  grading worker's, through the internal routes. They raise GradingJobFailed with a code instead of
  HTTP errors, like repositories/transcripts.py.
Contract: docs/api/grading-jobs-contract.md.
"""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail, contract code or None).
CODES = {
    "PT401": (401, 401, "Account is inactive or unavailable", None),
    "PT403": (403, 403, "Preliminary grading is not permitted", None),
    "PT404": (404, 404, "Submission not found", "submission_not_found"),
    "PT422": (422, 422, "A positive submission ID is required", None),
}
# viva_grading_start's PT409 messages: fixed text, passed on with a contract code.
PT409_MESSAGES = {
    "Grades for this exam are approved": "grades_locked",
    "Transcript is not ready": "transcript_not_ready",
    "Exam has no rubric": "rubric_missing",
}
# Worker-side database codes -> GradingJobFailed codes.
WORKER_CODES = {"PT404": "job_not_found", "PT409": "job_not_running", "PT422": "invalid_suggestions"}


class GradingJobFailed(Exception):
    def __init__(self, code: str):
        super().__init__(f"Grading job call failed: {code}")
        self.code = code


class GradingJobsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)

    async def _post(self, function: str, args: dict):
        async with AsyncClient(timeout=30) as client:
            return await client.post(
                f"{self.url.rstrip('/')}/rest/v1/rpc/{function}",
                headers={"apikey": self.key, "Content-Type": "application/json"},
                json=args,
            )

    # A grader's calls.

    async def start(self, actor_id: str, submission_id: str) -> Any:
        return await self._user("viva_grading_start", {"p_actor_id": actor_id, "p_submission_id": submission_id})

    async def status(self, actor_id: str, submission_id: str) -> Any:
        return await self._user("viva_grading_status", {"p_actor_id": actor_id, "p_submission_id": submission_id})

    async def _user(self, function: str, args: dict) -> Any:
        if not self.url or not self.key:
            raise HTTPException(503, "Grading service is not configured")
        unavailable = HTTPException(503, "Grading service unavailable")
        try:
            response = await self._post(function, args)
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected grading service response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if code == "PT409" and response.status_code == 409 and data.get("message") in PT409_MESSAGES:
            raise CodedHTTPException(409, data["message"], PT409_MESSAGES[data["message"]])
        if isinstance(code, str) and code in CODES and response.status_code == CODES[code][0]:
            _, status, message, contract_code = CODES[code]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, message, contract_code, headers)
            raise HTTPException(status, message, headers)
        raise unavailable

    # The grading worker's calls.

    async def claim(self, lease_seconds: int) -> dict | None:
        return await self._worker("viva_grading_claim", {"p_lease_seconds": lease_seconds}, nullable=True)

    async def payload(self, job_id: str) -> dict | None:
        return await self._worker("viva_grading_payload", {"p_job_id": job_id}, nullable=True)

    async def complete(self, job_id: str, model: str, prompt_version: str, suggestions: list[dict]) -> dict:
        return await self._worker("viva_grading_complete", {
            "p_job_id": job_id, "p_model_name": model, "p_prompt_version": prompt_version, "p_suggestions": suggestions,
        })

    async def fail(self, job_id: str, reason: str) -> dict:
        return await self._worker("viva_grading_fail", {"p_job_id": job_id, "p_reason": reason})

    async def _worker(self, function: str, args: dict, nullable: bool = False) -> Any:
        if not self.url or not self.key:
            raise GradingJobFailed("not_configured")
        try:
            response = await self._post(function, args)
            data = response.json()
        except (HTTPError, ValueError):
            raise GradingJobFailed("unavailable") from None
        if response.status_code == 200 and (isinstance(data, dict) or (nullable and data is None)):
            return data
        code = data.get("code") if isinstance(data, dict) else None
        if isinstance(code, str) and code in WORKER_CODES and response.status_code == int(code[2:]):
            raise GradingJobFailed(WORKER_CODES[code])
        raise GradingJobFailed("unavailable")


def grading_jobs_repository(request: Request) -> GradingJobsRepository:
    return GradingJobsRepository(request)
