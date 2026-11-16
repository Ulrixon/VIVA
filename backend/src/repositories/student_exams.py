"""Server-only PostgREST RPCs for the student exam list and one exam's prompts (schema sections 13, 26)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError


class StudentExamsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Exam service is not configured")

    async def list_for_student(self, actor_id: str) -> Any:
        # New sb_secret_* keys go in apikey, not Authorization: Bearer. The
        # SQL function filters by p_actor_id, which comes only from the token.
        return await self._call("viva_student_exams_list", {"p_actor_id": actor_id})

    async def read_for_student(self, actor_id: str, exam_id: str) -> Any:
        # An exam the caller may not take is PT404, the same as a missing one.
        return await self._call("viva_student_exam_read", {"p_actor_id": actor_id, "p_exam_id": exam_id}, {
            "PT404": (404, "Exam not found"), "PT422": (422, "A positive exam ID is required"),
        })

    async def _call(self, function: str, args: dict[str, Any], codes: dict[str, tuple[int, str]] | None = None) -> Any:
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{function}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=args,
                )
        except HTTPError:
            raise HTTPException(503, "Exam service unavailable") from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected exam service response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if code == "PT401" and response.status_code == 401:
            raise HTTPException(401, "Account is inactive or unavailable", {"WWW-Authenticate": "Bearer"})
        status, detail = (codes or {}).get(code, (None, None)) if isinstance(code, str) else (None, None)
        if status and response.status_code == status:
            raise HTTPException(status, detail)
        raise HTTPException(503, "Exam service unavailable")


def student_exams_repository(request: Request) -> StudentExamsRepository:
    return StudentExamsRepository(request)
