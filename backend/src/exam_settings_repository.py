"""Server-only PostgREST RPCs. Never forward the caller's JWT as the DB identity."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError


class ExamSettingsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Exam settings service is not configured")

    async def rpc(self, name: str, payload: dict[str, Any]) -> Any:
        # New sb_secret_* keys go in apikey, not Authorization: Bearer.
        # The service-role-only SQL function rechecks course/assignment access
        # using p_actor_id supplied exclusively by the verified auth dependency.
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{name}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=payload,
                )
        except HTTPError:
            raise HTTPException(503, "Exam settings service unavailable") from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected exam settings service response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages, request bodies, or credentials.
        codes = {
            "PT401": (401, "Account is inactive or unavailable"),
            "PT403": (403, "Insufficient exam permissions"),
            "PT404": (404, "Exam not found"),
            "PT409": (409, "Exam changed; reload before saving your changes"),
            "PT422": (422, "Invalid settings or ineligible grader assignment"),
        }
        code = data.get("code") if isinstance(data, dict) else None
        if isinstance(code, str) and code in codes and response.status_code == codes[code][0]:
            status, message = codes[code]
            headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
            raise HTTPException(status, message, headers)
        raise HTTPException(503, "Exam settings service unavailable")


def exam_settings_repository(request: Request) -> ExamSettingsRepository:
    return ExamSettingsRepository(request)
