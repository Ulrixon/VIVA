"""Server-only PostgREST RPC for double grading reads (schema section 31)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail, contract code or None).
# PostgREST answers a PTnnn error with HTTP status nnn.
CODES = {
    "PT401": (401, 401, "Account is inactive or unavailable", None),
    "PT403": (403, 403, "Double grading is not permitted", None),
    "PT404": (404, 404, "Submission not found", "submission_not_found"),
    "PT422": (422, 422, "A positive submission ID is required", None),
}


class DoubleGradingRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Double grading service is not configured")

    async def read(self, actor_id: str, submission_id: str) -> Any:
        return await self._rpc("viva_double_grading_read", {"p_actor_id": actor_id, "p_submission_id": submission_id})

    async def disagreements(self, actor_id: str, exam_id: str, submission_id: str | None) -> Any:
        return await self._rpc("viva_disagreement_review", {"p_actor_id": actor_id, "p_exam_id": exam_id, "p_submission_id": submission_id})

    async def _rpc(self, function: str, args: dict) -> Any:
        # p_actor_id comes only from the verified token.
        unavailable = HTTPException(503, "Double grading service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{function}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=args,
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected double grading response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if isinstance(code, str) and code in CODES and response.status_code == CODES[code][0]:
            _, status, detail, contract_code = CODES[code]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, detail, contract_code, headers)
            raise HTTPException(status, detail, headers)
        raise unavailable


def double_grading_repository(request: Request) -> DoubleGradingRepository:
    return DoubleGradingRepository(request)
