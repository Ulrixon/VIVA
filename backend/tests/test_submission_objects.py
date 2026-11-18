import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from core.errors import CodedHTTPException
import storage.submission_objects as module

NOW = datetime(2026, 11, 11, 12, tzinfo=timezone.utc)
REPO = SimpleNamespace(account_id="synthetic-account", access_key_id="synthetic-access", secret_access_key="synthetic-secret")
INFO = module.SubmissionObject(1000, "video/webm", '"object-etag"', b"\x1aE\xdf\xa3" + b"x" * 28)


def transport(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))


def inspect(monkeypatch, response):
    transport(monkeypatch, lambda request: response)
    return asyncio.run(module.inspect_object(REPO, "synthetic-bucket", "uploads/file.webm", NOW))


def test_inspection_reads_only_a_bounded_range_and_private_metadata(monkeypatch):
    seen = []
    def handler(request):
        seen.append(request)
        return httpx.Response(206, headers={"Content-Range": "bytes 0-31/1000", "Content-Type": "video/webm", "ETag": '"object-etag"'}, content=INFO.prefix)
    transport(monkeypatch, handler)
    assert asyncio.run(module.inspect_object(REPO, "synthetic-bucket", "uploads/file.webm", NOW)) == INFO
    assert len(seen) == 1 and seen[0].method == "GET" and seen[0].headers["Range"] == "bytes=0-31"
    assert "X-Amz-Signature=" in str(seen[0].url)


def test_missing_and_empty_objects_are_explicit(monkeypatch):
    assert inspect(monkeypatch, httpx.Response(404, content=b"missing")) is None
    value = inspect(monkeypatch, httpx.Response(416, headers={"Content-Type": "video/webm"}, content=b"range"))
    assert value.size == 0 and value.prefix == b""


@pytest.mark.parametrize("response", [
    httpx.Response(200, content=b"x" * 1000),
    httpx.Response(206, headers={"Content-Range": "bytes 0-31/1000"}, content=b"x" * 32),
    httpx.Response(206, headers={"Content-Range": "bytes 0-31/1000", "ETag": '"etag"'}, content=b"short"),
    httpx.Response(206, headers={"Content-Range": "bytes 0-31/1000", "ETag": '"etag"'}, content=b"x" * 33),
    httpx.Response(206, headers={"Content-Range": "bytes 0-63/1000", "ETag": '"etag"'}, content=b"x" * 32),
    httpx.Response(206, headers={"Content-Range": "bytes 0-31/0", "ETag": '"etag"'}, content=b"x" * 32),
    httpx.Response(302, headers={"Location": "https://untrusted.invalid/private"}),
    httpx.Response(503, content=b"private storage error"),
])
def test_inspection_refuses_ignored_ranges_bad_metadata_or_truncated_bytes(monkeypatch, response):
    with pytest.raises(CodedHTTPException) as caught:
        inspect(monkeypatch, response)
    assert caught.value.status_code == 503 and caught.value.code == "storage_unavailable"
    assert "private" not in str(caught.value.detail)


def test_small_pdf_can_be_inspected_without_padding_to_32_bytes(monkeypatch):
    response = httpx.Response(206, headers={"Content-Range": "bytes 0-7/8", "ETag": '"pdf-etag"', "Content-Type": "application/pdf"}, content=b"%PDF-1.7")
    value = inspect(monkeypatch, response)
    assert value.size == 8 and value.prefix == b"%PDF-1.7"


def test_conditional_copy_signs_the_source_etag_and_uses_a_different_private_target(monkeypatch):
    seen = []
    def handler(request):
        seen.append(request)
        return httpx.Response(200, content=b'<CopyObjectResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><ETag>"copied"</ETag></CopyObjectResult>')
    transport(monkeypatch, handler)
    asyncio.run(module.copy_final_object(REPO, "synthetic-bucket", "uploads/one file.webm", "submissions/private/video.webm", INFO, NOW))
    request = seen[0]
    assert request.method == "PUT" and request.url.path.endswith("/submissions/private/video.webm")
    assert request.headers["x-amz-copy-source"] == "/synthetic-bucket/uploads/one%20file.webm"
    assert request.headers["x-amz-copy-source-if-match"] == '"object-etag"'
    signed = parse_qs(urlsplit(str(request.url)).query)["X-Amz-SignedHeaders"][0]
    assert signed == "host;x-amz-copy-source;x-amz-copy-source-if-match"
    assert request.content == b""


def test_changed_staging_file_is_not_copied(monkeypatch):
    transport(monkeypatch, lambda r: httpx.Response(412, content=b"precondition failed"))
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(module.copy_final_object(REPO, "bucket", "uploads/x", "submissions/x", INFO, NOW))
    assert (caught.value.status_code, caught.value.code) == (422, "object_changed")


@pytest.mark.parametrize("response", [
    httpx.Response(200, content=b"<Error><Message>private failure</Message></Error>"),
    httpx.Response(200, content=b"not xml private"),
    httpx.Response(200, content=b"<CopyObjectResult/>"),
    httpx.Response(503, content=b"private"),
])
def test_http_200_copy_errors_are_not_mistaken_for_success(monkeypatch, response):
    transport(monkeypatch, lambda r: response)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(module.copy_final_object(REPO, "bucket", "uploads/x", "submissions/x", INFO, NOW))
    assert caught.value.status_code == 503 and "private" not in str(caught.value.detail)


def test_inspection_network_error_has_a_fixed_message(monkeypatch):
    def handler(request):
        raise httpx.ConnectError("private signed URL", request=request)
    transport(monkeypatch, handler)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(module.inspect_object(REPO, "bucket", "uploads/x", NOW))
    assert caught.value.status_code == 503 and "private signed" not in str(caught.value.detail)
