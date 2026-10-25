import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app import app
from core.auth import CurrentUser, current_user
from core.errors import CodedHTTPException
from test_upload_url import STUDENT, api, make_repository, use  # noqa: F401  (api is a fixture)

UPLOAD_ID = "0b8f7a52-2c1e-4c55-9a8e-4f0f6f0a1d2e"


def complete(client, body):
    return client.post("/CompleteUpload", json=body)


def test_load_upload_is_unavailable_until_c1(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(200, json={}))
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.load_upload("u"))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")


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
