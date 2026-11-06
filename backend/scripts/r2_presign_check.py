"""Task 9.1 live check: presigned R2 uploads, signed length, CORS, and expiry.

Reads R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY from backend/.dev.vars and
never prints them. Writes only synthetic objects under spike/ and deletes them.
Usage: uv run python scripts/r2_presign_check.py --account-id <id>
"""

import argparse
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND / "src"))

from storage.presign import presign_url, r2_object_url  # noqa: E402

BUCKET = "viva-dev-recordings"
BODY = b"viva-presign-check"
ALLOWED_ORIGIN = "https://viva-dev.pages.dev"


def read_dev_vars():
    values = {}
    for line in (BACKEND / ".dev.vars").read_text().splitlines():
        name, sep, value = line.partition("=")
        if sep and not name.lstrip().startswith("#"):
            values[name.strip()] = value.strip()
    return values["R2_ACCESS_KEY_ID"], values["R2_SECRET_ACCESS_KEY"]


def send(method, url, body=None, headers=None):
    request = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--account-id", required=True)
    account_id = parser.parse_args().account_id
    key_id, secret = read_dev_vars()

    def sign(method, key, expires_in=120, headers=None):
        return presign_url(
            method,
            r2_object_url(account_id, BUCKET, key),
            access_key_id=key_id,
            secret_access_key=secret,
            expires_in=expires_in,
            now=datetime.now(timezone.utc),
            signed_headers=headers,
        )

    upload_headers = {"Content-Type": "text/plain", "Content-Length": str(len(BODY))}
    key = f"spike/{uuid.uuid4()}.txt"
    written = [key]
    results = []

    def check(name, ok, status):
        results.append(ok)
        print(f"{'PASS' if ok else 'FAIL'} {name} {status}")

    try:
        url = sign("PUT", key, headers=upload_headers)
        status, _, _ = send("PUT", url, BODY, {"Content-Type": "text/plain"})
        check("upload", status == 200, status)

        status, _, body = send("PUT", url, BODY + b"!", {"Content-Type": "text/plain"})
        check("length_mismatch", status == 403 and b"SignatureDoesNotMatch" in body, status)

        def preflight(origin):
            return send(
                "OPTIONS",
                url,
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "PUT",
                    "Access-Control-Request-Headers": "content-type",
                },
            )

        status, headers, _ = preflight(ALLOWED_ORIGIN)
        allow = {k.lower(): v for k, v in headers.items()}.get("access-control-allow-origin")
        check("preflight", allow == ALLOWED_ORIGIN, f"{status} allow-origin={allow}")

        preview = "https://abc123.viva-dev.pages.dev"
        status, headers, _ = preflight(preview)
        allow = {k.lower(): v for k, v in headers.items()}.get("access-control-allow-origin")
        check("preview_origin", allow == preview, f"{status} allow-origin={allow}")

        status, headers, _ = preflight("https://evil.example")
        allow = {k.lower(): v for k, v in headers.items()}.get("access-control-allow-origin")
        check("foreign_origin", allow is None, f"{status} allow-origin={allow}")

        expired_key = f"spike/{uuid.uuid4()}.txt"
        written.append(expired_key)
        expired_url = sign("PUT", expired_key, expires_in=1, headers=upload_headers)
        time.sleep(2)
        status, headers, body = send(
            "PUT", expired_url, BODY, {"Content-Type": "text/plain", "Origin": ALLOWED_ORIGIN}
        )
        check("expired", status == 403 and b"ExpiredRequest" in body, status)
        # Informational: the contract says this 403 carries no CORS headers.
        allow = {k.lower(): v for k, v in headers.items()}.get("access-control-allow-origin")
        print(f"INFO expired_cors allow-origin={allow}")
    finally:
        statuses = [send("DELETE", sign("DELETE", k))[0] for k in written]
        check("cleanup", all(s == 204 for s in statuses), statuses)

    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
