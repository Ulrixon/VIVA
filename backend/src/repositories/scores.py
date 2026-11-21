"""Server-only PostgREST RPC for saving a criterion score (viva_score_submit)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail).
CODES = {
    "PT401": (401, 401, "Account is inactive or unavailable"),
    "PT403": (403, 403, "Scoring is not permitted"),
    "PT404": (404, 404, "Submission not found"),
}
# The function's PT409 messages: fixed text, passed on with a contract code.
PT409_MESSAGES = {
    "Grades for this exam are approved": "grades_locked",
    "Submission is graded by another grader": "graded_by_another_grader",
}
# The function's PT422 messages: fixed text that names the problem, safe to pass on.
PT422_MESSAGES = {
    "Positive submission and criterion IDs are required",
    "Decision must be accepted, overridden or annotated",
    "Points or time spent are invalid",
    "Criterion is not in this exam",
    "Points exceed the criterion maximum",
    "Suggestion is not for this submission and criterion",
    "Intervals are invalid for this submission",
}


class ScoresRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Score service is not configured")

    async def submit(self, actor_id: str, args: dict) -> Any:
        # p_actor_id comes only from the verified token.
        unavailable = HTTPException(503, "Score service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/viva_score_submit",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json={"p_actor_id": actor_id, **args},
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected score service response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        message = data.get("message") if isinstance(data, dict) else None
        if code == "PT409" and response.status_code == 409 and message in PT409_MESSAGES:
            raise CodedHTTPException(409, message, PT409_MESSAGES[message])
        if code == "PT422" and response.status_code == 422:
            raise HTTPException(422, message if message in PT422_MESSAGES else "Score is not valid for this submission")
        if isinstance(code, str) and code in CODES and response.status_code == CODES[code][0]:
            _, status, detail = CODES[code]
            raise HTTPException(status, detail, {"WWW-Authenticate": "Bearer"} if status == 401 else None)
        raise unavailable


def scores_repository(request: Request) -> ScoresRepository:
    return ScoresRepository(request)
