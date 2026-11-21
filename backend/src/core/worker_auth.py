"""Shared-secret guards for the CS Launch workers' internal routes.

The transcription worker holds only TRANSCRIPTION_WORKER_SECRET and the grading worker only
GRADING_WORKER_SECRET, so one leaked secret does not open the other queue (task 13.2).
User JWTs are never accepted here.
"""

import hmac
from collections.abc import Callable

from fastapi import HTTPException, Request

from core.errors import CodedHTTPException


def worker_guard(secret_name: str, label: str) -> Callable[[Request], None]:
    def guard(request: Request) -> None:
        secret = getattr(request.scope.get("env"), secret_name, None)
        if not secret:
            # Fail closed: an unset secret must never mean open access.
            raise CodedHTTPException(503, f"{label} worker auth is not configured", "worker_auth_unavailable")
        header = request.headers.get("authorization", "")
        if not hmac.compare_digest(header.encode(), f"Bearer {secret}".encode()):
            raise HTTPException(401, "Invalid worker token", headers={"WWW-Authenticate": "Bearer"})

    return guard


require_worker = worker_guard("TRANSCRIPTION_WORKER_SECRET", "Transcription")
require_grading_worker = worker_guard("GRADING_WORKER_SECRET", "Grading")
