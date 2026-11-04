"""Signed upload tokens: POST /UploadUrl hands one out as uploadId, POST /CompleteUpload reads it back.

The token carries what /UploadUrl checked and promised (student, exam, kind, type, size, object key,
expiry), signed with HMAC-SHA256, so no pending-upload row is stored (upload contract section 8).
Format: base64url(JSON claims) "." base64url(signature over the first part).
"""

import base64
import binascii
import hashlib
import hmac
import json


class InvalidUploadToken(Exception):
    pass


class ExpiredUploadToken(Exception):
    pass


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _signature(payload: str, secret: str) -> str:
    return _b64(hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest())


def sign_upload_token(claims: dict, secret: str) -> str:
    if not secret:
        raise ValueError("Upload token secret is not set")
    payload = _b64(json.dumps(claims, separators=(",", ":"), sort_keys=True).encode())
    return f"{payload}.{_signature(payload, secret)}"


def read_upload_token(token: str, secret: str, now: int) -> dict:
    """Return the claims; raise InvalidUploadToken (forged or malformed) or ExpiredUploadToken."""
    if not secret:
        raise ValueError("Upload token secret is not set")
    payload, dot, signature = token.partition(".")
    if not dot or not payload or not hmac.compare_digest(signature.encode(), _signature(payload, secret).encode()):
        raise InvalidUploadToken
    try:
        claims = json.loads(_unb64(payload))
    except (ValueError, binascii.Error):
        raise InvalidUploadToken from None
    exp = claims.get("exp") if isinstance(claims, dict) else None
    if isinstance(exp, bool) or not isinstance(exp, int):
        raise InvalidUploadToken
    if now >= exp:
        raise ExpiredUploadToken
    return claims
