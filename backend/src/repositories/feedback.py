"""Server-only PostgREST RPC for student feedback (schema section 36)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail, contract code or None).
CODES = {
    "PT401": (401, 401, "Account is inactive or unavailable", None),
    "PT403": (403, 403, "Feedback access is not permitted", None),
    "PT404": (404, 404, "Submission not found", "submission_not_found"),
    "PT409": (409, 409, "Approved grades are incomplete", "grades_incomplete"),
    "PT422": (422, 422, "A positive submission ID is required", None),
}


class FeedbackRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Feedback service is not configured")

    async def read(self, actor_id: str, submission_id: str) -> Any:
        # p_actor_id comes only from the verified token.
        unavailable = HTTPException(503, "Feedback service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/viva_student_feedback",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json={"p_actor_id": actor_id, "p_submission_id": submission_id},
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected feedback response") from None
        if response.status_code == 200:
            return data
        # Pass on only known codes with our own text; never echo database messages.
        code = data.get("code") if isinstance(data, dict) else None
        if code == "PT409" and data.get("message") != CODES["PT409"][2]:
            raise unavailable
        if isinstance(code, str) and code in CODES and response.status_code == CODES[code][0]:
            _, status, message, contract_code = CODES[code]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, message, contract_code, headers)
            raise HTTPException(status, message, headers)
        raise unavailable


def feedback_repository(request: Request) -> FeedbackRepository:
    return FeedbackRepository(request)
