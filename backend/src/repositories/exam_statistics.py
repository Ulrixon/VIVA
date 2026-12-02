"""Server-only PostgREST RPC for exam statistics (schema section 34, task 17.2)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail, contract code or None).
# PostgREST answers a PTnnn error with HTTP status nnn.
CODES = {
    "PT401": (401, 401, "Account is inactive or missing", None),
    "PT403": (403, 403, "Exam statistics are not permitted", None),
    "PT404": (404, 404, "Exam not found", "exam_not_found"),
    "PT422": (422, 422, "A positive exam ID is required", None),
}


class ExamStatisticsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Exam statistics service is not configured")

    async def read(self, actor_id: str, exam_id: str) -> Any:
        # p_actor_id comes only from the verified token.
        unavailable = HTTPException(503, "Exam statistics service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/viva_exam_statistics",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json={"p_actor_id": actor_id, "p_exam_id": exam_id},
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected exam statistics response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if isinstance(code, str) and code in CODES and response.status_code == CODES[code][0]:
            _, status, message, contract_code = CODES[code]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, message, contract_code, headers)
            raise HTTPException(status, message, headers)
        raise unavailable


def exam_statistics_repository(request: Request) -> ExamStatisticsRepository:
    return ExamStatisticsRepository(request)
