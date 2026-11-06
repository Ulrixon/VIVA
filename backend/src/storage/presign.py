"""SigV4 query-string presigning for R2's S3 API, stdlib only so it runs on Pyodide."""

import hashlib
import hmac
from collections.abc import Mapping
from datetime import datetime, timezone
from urllib.parse import quote, urlsplit

MAX_EXPIRES = 604800  # SigV4's limit: seven days.


def r2_object_url(account_id: str, bucket: str, key: str) -> str:
    return (
        f"https://{account_id}.r2.cloudflarestorage.com/{bucket}/{quote(key, safe='/-_.~')}"
    )


def _hmac(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def presign_url(
    method: str,
    url: str,
    *,
    access_key_id: str,
    secret_access_key: str,
    expires_in: int,
    now: datetime,
    region: str = "auto",
    signed_headers: Mapping[str, str] | None = None,
) -> str:
    if not 1 <= expires_in <= MAX_EXPIRES:
        raise ValueError(f"expires_in must be 1-{MAX_EXPIRES} seconds")
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    now = now.astimezone(timezone.utc)
    parts = urlsplit(url)
    headers = {k.lower(): str(v).strip() for k, v in (signed_headers or {}).items()}
    headers["host"] = parts.netloc
    header_names = ";".join(sorted(headers))
    date = now.strftime("%Y%m%d")
    scope = f"{date}/{region}/s3/aws4_request"
    params = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{access_key_id}/{scope}",
        "X-Amz-Date": now.strftime("%Y%m%dT%H%M%SZ"),
        "X-Amz-Expires": str(expires_in),
        "X-Amz-SignedHeaders": header_names,
    }
    query = "&".join(
        f"{quote(k, safe='-_.~')}={quote(v, safe='-_.~')}" for k, v in sorted(params.items())
    )
    # The path is used as given: r2_object_url has already encoded it once.
    canonical = "\n".join(
        [
            method,
            parts.path or "/",
            query,
            "".join(f"{k}:{headers[k]}\n" for k in sorted(headers)),
            header_names,
            "UNSIGNED-PAYLOAD",
        ]
    )
    to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            params["X-Amz-Date"],
            scope,
            hashlib.sha256(canonical.encode()).hexdigest(),
        ]
    )
    key = _hmac(f"AWS4{secret_access_key}".encode(), date)
    for part in (region, "s3", "aws4_request"):
        key = _hmac(key, part)
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    return f"{parts.scheme}://{parts.netloc}{parts.path}?{query}&X-Amz-Signature={signature}"
