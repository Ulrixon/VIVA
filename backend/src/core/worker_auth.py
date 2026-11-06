"""Shared-secret guard for the transcription worker's internal routes.

The worker on CS Launch holds only TRANSCRIPTION_WORKER_SECRET. User JWTs are never accepted here.
"""

import hmac

from fastapi import HTTPException, Request

from core.errors import CodedHTTPException


def require_worker(request: Request) -> None:
    secret = getattr(request.scope.get("env"), "TRANSCRIPTION_WORKER_SECRET", None)
    if not secret:
        # Fail closed: an unset secret must never mean open access.
        raise CodedHTTPException(503, "Transcription worker auth is not configured", "worker_auth_unavailable")
    header = request.headers.get("authorization", "")
    if not hmac.compare_digest(header.encode(), f"Bearer {secret}".encode()):
        raise HTTPException(401, "Invalid worker token", headers={"WWW-Authenticate": "Bearer"})
