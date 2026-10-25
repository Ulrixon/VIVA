import asyncio
import json
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException

import repositories.uploads as module
from core.errors import CodedHTTPException

STUDENT = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
ENV = {
    "SUPABASE_URL": "https://db.example/", "SUPABASE_SECRET_KEY": "sb_secret_synthetic",
    "R2_ACCOUNT_ID": "acct", "R2_RECORDINGS_BUCKET": "viva-dev-recordings", "R2_REPORTS_BUCKET": "viva-dev-reports",
    "R2_ACCESS_KEY_ID": "synthetic-key-id", "R2_SECRET_ACCESS_KEY": "synthetic-secret",
}


def make_repository(monkeypatch, handler, **env):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    return module.UploadsRepository(SimpleNamespace(scope={"env": SimpleNamespace(**(ENV | env))}))


def test_repository_posts_the_eligibility_rpc_with_the_server_key(monkeypatch):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"exam_found": False})

    repo = make_repository(monkeypatch, handler)
    assert asyncio.run(repo.eligibility(STUDENT, 42)) == {"exam_found": False}
    [request] = calls
    assert str(request.url) == "https://db.example/rest/v1/rpc/viva_upload_eligibility"
    assert request.headers["apikey"] == "sb_secret_synthetic"
    assert json.loads(request.content) == {"p_actor_id": STUDENT, "p_exam_id": 42}


def test_repository_reads_r2_settings_and_leaves_missing_ones_none(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(200, json={}), R2_SECRET_ACCESS_KEY=None)
    assert (repo.account_id, repo.recordings_bucket, repo.reports_bucket) == ("acct", "viva-dev-recordings", "viva-dev-reports")
    assert repo.access_key_id == "synthetic-key-id"
    assert repo.secret_access_key is None


def test_repository_requires_supabase_settings():
    with pytest.raises(HTTPException) as caught:
        module.UploadsRepository(SimpleNamespace(scope={}))
    assert caught.value.status_code == 503


def test_inactive_account_is_401(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(401, json={"code": "PT401", "message": "inactive"}))
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.eligibility(STUDENT, 42))
    assert caught.value.status_code == 401


@pytest.mark.parametrize("response", [
    httpx.Response(500, json={"code": "XX000", "message": "secret detail"}),
    httpx.Response(200, text="not json"),
    httpx.Response(200, json=["not", "an", "object"]),
])
def test_unexpected_database_replies_are_503_without_detail(monkeypatch, response):
    repo = make_repository(monkeypatch, lambda r: response)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.eligibility(STUDENT, 42))
    assert (caught.value.status_code, caught.value.detail) == (503, "Upload service unavailable")


def test_transport_error_is_503(monkeypatch):
    def handler(request):
        raise httpx.ConnectError("down")

    repo = make_repository(monkeypatch, handler)
    with pytest.raises(HTTPException) as caught:
        asyncio.run(repo.eligibility(STUDENT, 42))
    assert caught.value.status_code == 503


def test_pending_upload_storage_is_unavailable_until_c1(monkeypatch):
    repo = make_repository(monkeypatch, lambda r: httpx.Response(200, json={}))
    with pytest.raises(CodedHTTPException) as caught:
        asyncio.run(repo.create_pending_upload(
            upload_id="u", actor_id=STUDENT, exam_id=42, kind="video", content_type="video/webm",
            size_bytes=1, bucket="b", key="k", expires_at=datetime.now(timezone.utc),
        ))
    assert (caught.value.status_code, caught.value.code) == (503, "storage_unavailable")
