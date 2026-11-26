"""Signed GET URLs for submission recordings, used by the transcription worker routes."""

from datetime import datetime, timezone
from typing import Any

from storage.presign import presign_url, r2_object_url

# Same settings POST /UploadUrl signs uploads with (wrangler vars + Worker secrets).
SETTINGS = ("R2_ACCOUNT_ID", "R2_RECORDINGS_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")


def recordings_configured(env: Any) -> bool:
    return all(getattr(env, name, None) for name in SETTINGS)


def signed_get_url(env: Any, key: str, expires_in: int) -> str:
    return presign_url(
        "GET",
        r2_object_url(env.R2_ACCOUNT_ID, env.R2_RECORDINGS_BUCKET, key),
        access_key_id=env.R2_ACCESS_KEY_ID,
        secret_access_key=env.R2_SECRET_ACCESS_KEY,
        expires_in=expires_in,
        now=datetime.now(timezone.utc),
    )


def signed_assembly_put(env: Any, key: str, expires_in: int) -> str:
    return presign_url(
        "PUT", r2_object_url(env.R2_ACCOUNT_ID, env.R2_RECORDINGS_BUCKET, key),
        access_key_id=env.R2_ACCESS_KEY_ID, secret_access_key=env.R2_SECRET_ACCESS_KEY,
        expires_in=expires_in, now=datetime.now(timezone.utc),
        signed_headers={"Content-Type": "video/mp4", "If-None-Match": "*"},
    )
