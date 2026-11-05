"""Short-lived R2 view links: presigned GET URLs (AWS Signature Version 4).

R2 bindings can't create URLs a browser can open, so view links are signed
for R2's S3 API with an R2 API token that may only read the submission
buckets. Signing is local computation: no request is sent to R2 here.

Settings (Worker vars and secrets, or container environment variables):
    R2_S3_ENDPOINT            https://<account-id>.r2.cloudflarestorage.com
    R2_ACCESS_KEY_ID          secret
    R2_SECRET_ACCESS_KEY      secret
    SUBMISSION_VIDEO_BUCKET   bucket holding submissions.video_r2_key objects
    SUBMISSION_REPORT_BUCKET  bucket holding submissions.report_r2_key objects
    VIEW_LINK_SECONDS         optional, default 900 (15 minutes)
"""

import hashlib
import hmac
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlsplit

from fastapi import Request

DEFAULT_SECONDS = 15 * 60
# SigV4 allows up to 7 days; links are meant to be short-lived.
MAX_SECONDS = 60 * 60


def _hmac(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode(), hashlib.sha256).digest()


def _encode(value: str) -> str:
    # SigV4 encoding: everything except unreserved characters.
    return quote(value, safe="-_.~")


def presign_get(host, path, access_key, secret_key, region, now, seconds, scheme="https"):
    """Return a presigned GET URL for an object path such as /bucket/key."""
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date = amz_date[:8]
    scope = f"{date}/{region}/s3/aws4_request"
    query = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{access_key}/{scope}",
        "X-Amz-Date": amz_date,
        "X-Amz-Expires": str(seconds),
        "X-Amz-SignedHeaders": "host",
    }
    canonical_query = "&".join(f"{_encode(name)}={_encode(value)}" for name, value in sorted(query.items()))
    canonical_path = quote(path, safe="/-_.~")
    canonical = "\n".join(["GET", canonical_path, canonical_query, f"host:{host}\n", "host", "UNSIGNED-PAYLOAD"])
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    key = _hmac(_hmac(_hmac(_hmac(f"AWS4{secret_key}".encode(), date), region), "s3"), "aws4_request")
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    return f"{scheme}://{host}{canonical_path}?{canonical_query}&X-Amz-Signature={signature}"


@dataclass(frozen=True)
class ViewLink:
    url: str
    expires_at: datetime


class ViewLinkSigner:
    def __init__(self, endpoint, access_key, secret_key, video_bucket, report_bucket,
                 seconds=DEFAULT_SECONDS, region="auto", clock=None):
        parts = urlsplit(endpoint or "")
        if parts.scheme != "https" or not parts.netloc or parts.path.strip("/") or parts.query:
            raise ValueError("R2_S3_ENDPOINT must be an https origin")
        if not all((access_key, secret_key, video_bucket, report_bucket)):
            raise ValueError("R2 credentials and bucket names are required")
        if not 60 <= seconds <= MAX_SECONDS:
            raise ValueError("VIEW_LINK_SECONDS must be between 60 and 3600")
        self.host = parts.netloc
        self.access_key = access_key
        self.secret_key = secret_key
        self.buckets = {"video": video_bucket, "report": report_bucket}
        self.seconds = seconds
        self.region = region
        self.clock = clock or (lambda: datetime.now(timezone.utc))

    def sign(self, kind: str, key: str) -> ViewLink:
        if not key or key.startswith("/"):
            raise ValueError("Object key is invalid")
        now = self.clock().replace(microsecond=0)
        url = presign_get(
            self.host, f"/{self.buckets[kind]}/{key}", self.access_key, self.secret_key,
            self.region, now, self.seconds,
        )
        return ViewLink(url, now + timedelta(seconds=self.seconds))


def view_link_signer(request: Request) -> ViewLinkSigner | None:
    """The configured signer, or None when view links are not set up."""
    env = request.scope.get("env")
    names = ("R2_S3_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
             "SUBMISSION_VIDEO_BUCKET", "SUBMISSION_REPORT_BUCKET")
    values = [getattr(env, name, None) for name in names]
    if not all(values):
        return None
    try:
        seconds = int(getattr(env, "VIEW_LINK_SECONDS", None) or DEFAULT_SECONDS)
        return ViewLinkSigner(*values, seconds=seconds)
    except ValueError:
        # Misconfigured: behave as not set up rather than sign bad links.
        return None
