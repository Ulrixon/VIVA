"""Server-only PostgREST RPCs for submission reads (schema section 18)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail, contract code or None).
# PostgREST answers a PTnnn error with HTTP status nnn.
COMMON = {
    "PT401": (401, 401, "Account is inactive or unavailable", None),
    "PT403": (403, 403, "Submission access is not permitted", None),
}
LIST_CODES = COMMON | {
    "PT404": (404, 404, "Exam not found", "exam_not_found"),
    "PT422": (422, 422, "Invalid class submissions request", None),
}
READ_CODES = COMMON | {
    "PT404": (404, 404, "Submission not found", "submission_not_found"),
    "PT422": (422, 422, "Invalid submission request", None),
}

# Section 17's own PT422 messages: fixed text with no data in it, so it is
# passed on. "Invalid page cursor" also gets the contract code.
PT422_MESSAGES = {
    "A positive exam ID is required": None,
    "A positive submission ID is required": None,
    "Limit must be between 1 and 100": None,
    "Invalid page cursor": "invalid_cursor",
}


class SubmissionsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Submission service is not configured")

    async def list_class(self, actor_id: str, exam_id: str, limit: int, after: dict[str, str] | None) -> Any:
        return await self._rpc("viva_class_submissions_list", {
            "p_actor_id": actor_id, "p_exam_id": exam_id, "p_limit": limit,
            "p_after_email": after["email"] if after else None,
            "p_after_student_id": after["student_id"] if after else None,
        }, LIST_CODES)

    async def read(self, actor_id: str, submission_id: str) -> Any:
        return await self._rpc("viva_submission_read", {
            "p_actor_id": actor_id, "p_submission_id": submission_id,
        }, READ_CODES)

    async def clips(self, submission_id: str) -> Any:
        return await self._rpc("viva_submission_clips", {"p_submission_id": submission_id}, READ_CODES)

    async def _rpc(self, name: str, payload: dict[str, Any], codes: dict) -> Any:
        # New sb_secret_* keys go in apikey, not Authorization: Bearer. The
        # SQL function checks access for p_actor_id, which comes only from
        # the verified token.
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{name}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=payload,
                )
        except HTTPError:
            raise HTTPException(503, "Submission service unavailable") from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected submission service response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages, object keys, or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if isinstance(code, str) and code in codes and response.status_code == codes[code][0]:
            _, status, message, contract_code = codes[code]
            if code == "PT422" and data.get("message") in PT422_MESSAGES:
                message = data["message"]
                contract_code = PT422_MESSAGES[message]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, message, contract_code, headers)
            raise HTTPException(status, message, headers)
        raise HTTPException(503, "Submission service unavailable")


def submissions_repository(request: Request) -> SubmissionsRepository:
    return SubmissionsRepository(request)
