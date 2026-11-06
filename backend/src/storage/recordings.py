"""Signed GET URLs for submission recordings, used by the transcription worker routes."""

from typing import Any


# shortcut: no presigner until PR #35 merges; wire presign_url and the RECORDINGS_BUCKET check here then.
def recordings_configured(env: Any) -> bool:
    return False


# shortcut: no presigner until PR #35 merges; wire presign_url and the RECORDINGS_BUCKET check here then.
def signed_get_url(env: Any, key: str, expires_in: int) -> str:
    raise NotImplementedError("Recording presigner arrives with PR #35")
