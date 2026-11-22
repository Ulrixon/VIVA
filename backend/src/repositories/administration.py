"""Server-only RPCs for accounts, courses and course staff (schema section 32),
and the Supabase Auth Admin API for an account's role claim and ban."""

from typing import Any

from fastapi import HTTPException, Request
from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException

# Section 32's messages are fixed text: message -> (status, contract code or None).
# Anything else is reported by its status alone, never echoed.
MESSAGES = {
    "Administration is not permitted": (403, None),
    "You cannot change your own account": (403, "own_account"),
    "Only instructors can create courses": (403, None),
    "Course staff access is not permitted": (403, None),
    "Course staff change is not permitted": (403, None),
    "User not found": (404, "user_not_found"),
    "Course not found": (404, "course_not_found"),
    "No active account uses this email": (404, "account_not_found"),
    "This person is not on the course staff": (404, "staff_not_found"),
    "A course with this code, term and section already exists": (409, "course_exists"),
    "This person is a student in this course": (409, "enrolled_as_student"),
    "This person is already an instructor of this course": (409, "already_instructor"),
    "A co-instructor needs the instructor account role": (409, "needs_instructor_account"),
    "A course must keep at least one instructor": (409, "last_instructor"),
    "A user ID is required": (422, None),
    "Role must be student, instructor or admin": (422, None),
    "Active must be true or false": (422, None),
    "Course code, title, term and section are invalid": (422, None),
    "A positive course ID is required": (422, None),
    "Course, email, course role and action are invalid": (422, None),
}
# PostgREST answers a PTnnn error with HTTP status nnn.
STATUSES = {"PT401": 401, "PT403": 403, "PT404": 404, "PT409": 409, "PT422": 422}


class AdministrationRepository:
    def __init__(self, request: Request):
        env = request.scope.get("env")
        self.url = getattr(env, "SUPABASE_URL", None)
        self.key = getattr(env, "SUPABASE_SECRET_KEY", None)
        if not self.url or not self.key:
            raise HTTPException(503, "Administration service is not configured")

    async def rpc(self, function: str, payload: dict[str, Any]) -> Any:
        # p_actor_id in the payload comes only from the verified token.
        unavailable = HTTPException(503, "Administration service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"{self.url.rstrip('/')}/rest/v1/rpc/{function}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=payload,
                )
        except HTTPError:
            raise unavailable from None
        try:
            data = response.json()
        except ValueError:
            raise HTTPException(503, "Unexpected administration response") from None
        if response.status_code == 200:
            return data
        # Do not echo database messages or credentials.
        code = data.get("code") if isinstance(data, dict) else None
        message = data.get("message") if isinstance(data, dict) else None
        status = STATUSES.get(code) if isinstance(code, str) else None
        if status is None or status != response.status_code:
            raise unavailable
        if status == 401:
            raise HTTPException(401, "Account is inactive or unavailable", {"WWW-Authenticate": "Bearer"})
        known = MESSAGES.get(message) if isinstance(message, str) else None
        if known and known[0] == status:
            if known[1]:
                raise CodedHTTPException(status, message, known[1])
            raise HTTPException(status, message)
        raise HTTPException(status, {403: "Not permitted", 404: "Not found", 409: "Conflict"}.get(status, "Invalid request"))

    async def update_auth_user(self, user_id: str, changes: dict[str, Any]) -> None:
        """Changes the account's app_metadata or ban in Supabase Auth (Admin API)."""
        failed = HTTPException(503, "Account service unavailable")
        try:
            async with AsyncClient(timeout=10) as client:
                response = await client.put(
                    f"{self.url.rstrip('/')}/auth/v1/admin/users/{user_id}",
                    headers={"apikey": self.key, "Content-Type": "application/json"},
                    json=changes,
                )
        except HTTPError:
            raise failed from None
        if response.status_code != 200:
            raise failed


def administration_repository(request: Request) -> AdministrationRepository:
    return AdministrationRepository(request)
