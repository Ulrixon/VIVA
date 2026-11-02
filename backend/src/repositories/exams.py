"""Server-only PostgREST RPCs for exam creation, update and read for editing (schema sections 14 to 16)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Database code -> (PostgREST status, API status, detail, contract code or None).
# PostgREST answers a PTnnn error with HTTP status nnn.
AUTH = {"PT401": (401, 401, "Account is inactive or unavailable", None)}
CREATE_CODES = AUTH | {
    "PT403": (403, 403, "Instructor access to this course is required", None),
    "PT404": (404, 404, "Course not found", None),
    "PT422": (422, 422, "Invalid question numbering or rubric", None),
}
UPDATE_CODES = AUTH | {
    "PT403": (403, 403, "Instructor access to this course is required", None),
    "PT404": (404, 404, "Exam not found", None),
    "PT409": (409, 409, "Exam changed; reload before saving your changes", "exam_changed"),
    "PT422": (422, 422, "Invalid question numbering or rubric", None),
    "PT423": (423, 409, "Questions and rubric can't change after a student has submitted", "content_locked"),
}

# The exam functions' own PT422 messages (schema sections 14 to 16). They
# are fixed text with no data in them, so they are passed on as the detail;
# any other PT422 message keeps the generic detail above.
PT422_MESSAGES = frozenset({
    "A positive exam ID is required",
    "An exam needs questions and a rubric array",
    "Change at least one editable field",
    "Changes must be an object",
    "Invalid question numbering or rubric",
})

READ_CODES = AUTH | {
    "PT403": (403, 403, "Instructor access to this course is required", None),
    "PT404": (404, 404, "Exam not found", None),
}


class ExamsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Exam service is not configured")

    async def create(self, actor_id: str, exam: dict[str, Any]) -> Any:
        return await self._rpc("viva_exam_create", {"p_actor_id": actor_id, "p_exam": exam}, CREATE_CODES)

    async def update(self, actor_id: str, exam_id: str, expected_updated_at: str, changes: dict[str, Any]) -> Any:
        return await self._rpc("viva_exam_update", {
            "p_actor_id": actor_id, "p_exam_id": exam_id,
            "p_expected_updated_at": expected_updated_at, "p_changes": changes,
        }, UPDATE_CODES)

    async def read_content(self, actor_id: str, exam_id: str) -> Any:
        return await self._rpc("viva_exam_read_content", {"p_actor_id": actor_id, "p_exam_id": exam_id}, READ_CODES)

    async def _rpc(self, name: str, payload: dict[str, Any], codes: dict) -> Any:
        # New sb_secret_* keys go in apikey, not Authorization: Bearer. The
        # SQL function rechecks course access for p_actor_id, which comes only
        # from the verified token.
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{name}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=payload,
                )
        except HTTPError:
            # The write may have committed; the client must reload, not retry.
            raise HTTPException(503, "Exam service unavailable") from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected exam service response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages, request bodies, or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if isinstance(code, str) and code in codes and response.status_code == codes[code][0]:
            _, status, message, contract_code = codes[code]
            if code == "PT422" and data.get("message") in PT422_MESSAGES:
                message = data["message"]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            if contract_code:
                raise CodedHTTPException(status, message, contract_code, headers)
            raise HTTPException(status, message, headers)
        raise HTTPException(503, "Exam service unavailable")


def exams_repository(request: Request) -> ExamsRepository:
    return ExamsRepository(request)
