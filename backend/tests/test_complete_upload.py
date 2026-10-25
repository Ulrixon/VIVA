import asyncio
from datetime import datetime, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from app import app
from core.auth import CurrentUser, current_user
from core.errors import CodedHTTPException
from services.uploads import UploadsService
from test_upload_url import STUDENT, api, make_repository, use  # noqa: F401  (api is a fixture)

UPLOAD_ID = "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e"


def complete(client, body):
    return client.post("/CompleteUpload", json=body)


def test_load_upload_is_unavailable_until_c1(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(200, json={}))
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.load_upload(STUDENT, "u"))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")


def test_the_upload_is_loaded_for_the_caller(api):
    # The C1 lookup must scope by owner, so a replay never returns another student's upload.
    client, repo = api
    calls = []

    async def load_upload(actor_id, upload_id):
        calls.append((actor_id, upload_id))
        raise CodedHTTPException(503, "Upload storage is not available yet", "storage_unavailable")

    repo.load_upload = load_upload
    complete(client, {"uploadId": UPLOAD_ID})
    assert calls == [(STUDENT, UPLOAD_ID)]


def test_valid_request_is_503_until_c1(api, monkeypatch):
    client, _ = api
    use(make_repository(monkeypatch, lambda r: httpx.Response(200, json={})))
    response = complete(client, {"uploadId": UPLOAD_ID})
    assert (response.status_code, response.json()["code"]) == (503, "storage_unavailable")


@pytest.mark.parametrize("value", [None, 7, "", ["x"]])
def test_malformed_upload_id_is_400(api, value):
    client, _ = api
    response = complete(client, {"uploadId": value})
    assert (response.status_code, response.json()["code"], response.json()["details"]) == (
        400, "invalid_request", {"field": "uploadId"},
    )


def test_missing_upload_id_is_400(api):
    client, _ = api
    response = complete(client, {})
    assert (response.status_code, response.json()["details"]) == (400, {"field": "uploadId"})


def test_non_json_body_is_400(api):
    client, _ = api
    response = client.post("/CompleteUpload", content=b"{x", headers={"Content-Type": "text/plain"})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_request")


def test_malformed_json_is_400(api):
    client, _ = api
    response = client.post("/CompleteUpload", content=b"{x", headers={"Content-Type": "application/json"})
    assert (response.status_code, response.json()["code"]) == (400, "invalid_request")


def test_no_token_is_401():
    with TestClient(app) as client:
        response = complete(client, {"uploadId": UPLOAD_ID})
    assert response.status_code == 401


def test_instructors_are_refused_before_the_body_is_read(api):
    client, _ = api
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, "instructor")
    response = client.post("/CompleteUpload", content=b"{not json", headers={"Content-Type": "application/json"})
    assert response.status_code == 403
    assert "code" not in response.json()


# --- R2 object check (contract section 8, step 5) ---------------------------

NOW = datetime(2026, 10, 25, 12, 0, tzinfo=timezone.utc)
KEY = "uploads/42/u/x.webm"


def test_head_object_sends_a_signed_head_to_the_object(monkeypatch):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, headers={"Content-Length": "1000", "Content-Type": "video/webm"})

    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.head_object("viva-dev-recordings", KEY, NOW)) == (1000, "video/webm")
    [request] = calls
    assert request.method == "HEAD"
    assert str(request.url).startswith(f"https://acct.r2.cloudflarestorage.com/viva-dev-recordings/{KEY}?")
    assert "X-Amz-Signature" in request.url.params


def test_head_object_missing_is_none(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(404))
    assert asyncio.run(repo.head_object("b", KEY, NOW)) is None


@pytest.mark.parametrize("response", [
    httpx.Response(403),
    httpx.Response(500, text="secret detail"),
    httpx.Response(200, headers={"Content-Type": "video/webm"}),
    httpx.Response(200, headers={"Content-Length": "-1", "Content-Type": "video/webm"}),
])
def test_head_object_unexpected_replies_are_503(monkeypatch, response):
    repo = make_repository(monkeypatch, lambda r: response)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.head_object("b", KEY, NOW))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")
    assert "secret" not in str(caught.value.detail)


def test_head_object_transport_error_is_503(monkeypatch):
    def handler(request):
        raise httpx.ConnectError("down")

    repo = make_repository(monkeypatch, handler)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.head_object("b", KEY, NOW))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")


def test_head_object_without_r2_settings_is_503(monkeypatch):
    calls = []
    repo = make_repository(monkeypatch, lambda r: calls.append(r) or httpx.Response(200), R2_SECRET_ACCESS_KEY=None)
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.head_object("b", KEY, NOW))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")
    assert calls == []


class HeadOnly:
    def __init__(self, result):
        self.result = result

    async def head_object(self, bucket, key, now):
        return self.result


@pytest.mark.parametrize("result, code", [
    (None, "object_missing"),
    ((0, "video/webm"), "object_size_mismatch"),
    ((999, "video/webm"), "object_size_mismatch"),
    ((1000, "video/mp4"), "object_type_mismatch"),
])
def test_verify_object_failures(result, code):
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(UploadsService(HeadOnly(result)).verify_object("b", KEY, "video/webm", 1000, NOW))
    assert (caught.value.status_code, caught.value.code) == (422, code)


def test_verify_object_accepts_a_match():
    asyncio.run(UploadsService(HeadOnly((1000, "video/webm"))).verify_object("b", KEY, "video/webm", 1000, NOW))
