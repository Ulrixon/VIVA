"""Bounded object inspection and conditional private final copies for exam submission.

Only the backend can address final keys. Browser PUT grants always target uploads/.
Copy destinations are unique per request, so a concurrent retry cannot overwrite
the keys already committed by another request. Losing copies remain unlinked.
"""

import logging
import re
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import quote
from xml.etree import ElementTree

from httpx import AsyncClient, HTTPError

from core.errors import CodedHTTPException
from storage.presign import presign_url, r2_object_url

# httpx INFO logs include the complete URL, whose signature grants access.
logging.getLogger("httpx").setLevel(logging.WARNING)


@dataclass(frozen=True)
class SubmissionObject:
    size: int
    content_type: str
    etag: str
    prefix: bytes


def unavailable() -> CodedHTTPException:
    return CodedHTTPException(503, "Upload storage is unavailable", "storage_unavailable")


def signed(repo, method: str, bucket: str, key: str, now: datetime, headers=None) -> str:
    if not (repo.account_id and repo.access_key_id and repo.secret_access_key and bucket):
        raise unavailable()
    try:
        return presign_url(method, r2_object_url(repo.account_id, bucket, key),
                           access_key_id=repo.access_key_id, secret_access_key=repo.secret_access_key,
                           expires_in=120, now=now.replace(microsecond=0), signed_headers=headers)
    except (TypeError, ValueError):
        raise unavailable() from None


async def inspect_object(repo, bucket: str, key: str, now: datetime) -> SubmissionObject | None:
    # GET with a body avoids httpx/Pyodide's bodyless HEAD/204 bug. Even if a
    # storage proxy ignores Range, never collect an entire student recording.
    url = signed(repo, "GET", bucket, key, now)
    try:
        async with AsyncClient(timeout=15) as client:
            async with client.stream("GET", url, headers={"Range": "bytes=0-31"}) as response:
                if response.status_code == 404:
                    return None
                if response.status_code == 416:
                    return SubmissionObject(0, response.headers.get("content-type", ""), "", b"")
                bounds = re.fullmatch(r"bytes 0-([0-9]+)/([0-9]+)", response.headers.get("content-range", ""))
                etag = response.headers.get("etag", "")
                if response.status_code != 206 or not bounds or not re.fullmatch(r'"[A-Za-z0-9._:-]{1,128}"', etag):
                    raise unavailable()
                end, size = int(bounds[1]), int(bounds[2])
                if size < 1 or end != min(size, 32) - 1:
                    raise unavailable()
                prefix = bytearray()
                async for chunk in response.aiter_bytes(chunk_size=32):
                    prefix.extend(chunk)
                    if len(prefix) > 32:
                        raise unavailable()
                if len(prefix) != end + 1:
                    raise unavailable()
                return SubmissionObject(size, response.headers.get("content-type", ""), etag, bytes(prefix))
    except HTTPError:
        raise unavailable() from None


async def copy_final_object(repo, bucket: str, source_key: str, final_key: str, source: SubmissionObject, now: datetime) -> None:
    headers = {"x-amz-copy-source": f"/{bucket}/{quote(source_key, safe='/-_.~')}",
               "x-amz-copy-source-if-match": source.etag}
    url = signed(repo, "PUT", bucket, final_key, now, headers)
    try:
        async with AsyncClient(timeout=90) as client:
            response = await client.put(url, headers=headers, content=b"")
    except HTTPError:
        raise unavailable() from None
    if response.status_code == 412:
        raise CodedHTTPException(422, "The selected upload changed. Upload the file again.", "object_changed")
    # CopyObject may carry an Error XML document inside an HTTP 200 response.
    try:
        root = ElementTree.fromstring(response.content)
        if response.status_code != 200 or root.tag.rsplit("}", 1)[-1] != "CopyObjectResult":
            raise ValueError
        if not any(child.tag.rsplit("}", 1)[-1] == "ETag" and child.text for child in root):
            raise ValueError
    except (ElementTree.ParseError, TypeError, ValueError):
        raise unavailable() from None
