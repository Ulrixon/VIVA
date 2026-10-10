from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str | None
    role: str


def _unauthorized():
    return HTTPException(401, "Invalid or missing token", {"WWW-Authenticate": "Bearer"})


async def current_user(request: Request) -> CurrentUser:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise _unauthorized()

    # Worker vars live in the ASGI scope; a missing one is a deployment error.
    env = request.scope.get("env")
    url, key = (getattr(env, n, None) for n in ("SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"))
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set")

    try:
        async with AsyncClient(timeout=5) as client:
            response = await client.get(
                f"{url}/auth/v1/user",
                headers={"apikey": key, "Authorization": f"Bearer {token.strip()}"},
            )
    except HTTPError:
        raise HTTPException(503, "Auth service unavailable")
    if response.status_code in (401, 403):
        raise _unauthorized()
    unexpected = HTTPException(503, "Unexpected auth service response")
    if response.status_code != 200:
        raise unexpected
    try:
        data = response.json()
        user_id = data["id"]
    except (ValueError, KeyError, TypeError):
        raise unexpected

    banned_until = data.get("banned_until")
    if banned_until and datetime.fromisoformat(banned_until) > datetime.now(timezone.utc):
        raise _unauthorized()

    role = (data.get("app_metadata") or {}).get("role") or "student"
    return CurrentUser(id=user_id, email=data.get("email"), role=role)
