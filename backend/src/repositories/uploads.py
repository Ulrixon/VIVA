"""Server-only data access for POST /UploadUrl (task 9.3, schema section 17)."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError



class UploadsRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Upload service is not configured")
        # Missing R2 settings surface later as 503 storage_unavailable.
        self.account_id = getattr(env, "R2_ACCOUNT_ID", None)
        self.recordings_bucket = getattr(env, "R2_RECORDINGS_BUCKET", None)
        self.reports_bucket = getattr(env, "R2_REPORTS_BUCKET", None)
        self.access_key_id = getattr(env, "R2_ACCESS_KEY_ID", None)
        self.secret_access_key = getattr(env, "R2_SECRET_ACCESS_KEY", None)
        self.upload_token_secret = getattr(env, "UPLOAD_TOKEN_SECRET", None)

    async def eligibility(self, actor_id: str, exam_id: int) -> dict[str, Any]:
        # p_actor_id comes only from the verified token.
        unavailable = HTTPException(503, "Upload service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/viva_upload_eligibility",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json={"p_actor_id": actor_id, "p_exam_id": exam_id},
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise unavailable from None
        if response.status_code == 200 and isinstance(data, dict):
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        if code == "PT401" and response.status_code == 401:
            raise HTTPException(401, "Account is inactive or unavailable", {"WWW-Authenticate": "Bearer"})
        raise unavailable


def uploads_repository(request: Request) -> UploadsRepository:
    return UploadsRepository(request)
