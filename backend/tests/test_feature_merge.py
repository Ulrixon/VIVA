"""Regression checks for the settings/upload merge; no live service calls."""

import functools
from types import SimpleNamespace

import httpx
import pytest
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from app import app
from core import auth
import repositories.exam_documents as database
import repositories.exam_settings as exam_settings_repository


SETTINGS_BODY = {
    "due_at": None,
    "is_published": False,
    "grader_ids": [],
    "expected_updated_at": "2026-10-13T12:00:00.123456Z",
}


@pytest.fixture
def merged_api(monkeypatch):
    state = SimpleNamespace(requests=[], storage_calls=[])

    class NoStorageWrites:
        async def put(self, *args):
            state.storage_calls.append("put")
            pytest.fail("Rejected authentication reached R2")

        async def delete(self, *args):
            state.storage_calls.append("delete")
            pytest.fail("Rejected authentication reached R2 cleanup")

    env = SimpleNamespace(
        SUPABASE_URL="https://merge-test.supabase.invalid",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_merge_test",
        SUPABASE_SECRET_KEY="sb_secret_merge_test",
        EXAM_DOCUMENTS_BUCKET=NoStorageWrites(),
    )

    def handler(request):
        state.requests.append(request)
        assert request.method == "GET"
        assert str(request.url) == "https://merge-test.supabase.invalid/auth/v1/user"
        assert request.headers["apikey"] == env.SUPABASE_PUBLISHABLE_KEY
        return httpx.Response(401, json={"message": "Synthetic rejected session"})

    factory = functools.partial(httpx.AsyncClient, transport=httpx.MockTransport(handler))
    for module in (auth, database, exam_settings_repository):
        monkeypatch.setattr(module, "AsyncClient", factory)

    # Existing feature suites use per-test dependency overrides on this app.
    # Exercise real authentication here without borrowing another suite's DI.
    previous_overrides = app.dependency_overrides.copy()
    app.dependency_overrides.clear()

    async def with_env(scope, receive, send):
        scope["env"] = env
        await app(scope, receive, send)

    try:
        with TestClient(with_env) as client:
            state.client = client
            yield state
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous_overrides)


def test_both_feature_routers_are_registered():
    paths = app.openapi()["paths"]
    assert "post" in paths["/exams/{exam_id}/documents"]
    assert {"get", "put"} <= paths["/exams/{exam_id}/settings"].keys()
    assert "get" in paths["/exams/{exam_id}/graders"]
    assert "get" in paths["/exams/{exam_id}"]
    assert "get" in paths["/exams"]


def test_one_cors_middleware_has_the_combined_least_scope_policy():
    middleware = [item for item in app.user_middleware if item.cls is CORSMiddleware]
    assert len(middleware) == 1
    options = middleware[0].kwargs
    assert set(options["allow_methods"]) == {"GET", "PUT", "POST"}
    assert set(options["allow_headers"]) == {"Authorization", "Content-Type", "X-Filename"}
    assert options["allow_credentials"] is False
    assert set(options["allow_origins"]) == {
        "https://viva-dev.pages.dev",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    }


@pytest.mark.parametrize("token", [None, "synthetic-invalid-session"])
@pytest.mark.parametrize(
    "method,path",
    [
        ("POST", "/exams/7/documents"),
        ("GET", "/exams/7/settings"),
        ("PUT", "/exams/7/settings"),
    ],
)
def test_each_feature_rejects_missing_or_invalid_auth_before_database_and_storage(merged_api, method, path, token):
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    if method == "POST":
        headers |= {"Content-Type": "application/pdf", "X-Filename": "synthetic.pdf"}
        response = merged_api.client.post(path, content=b"%PDF-1.7\nsynthetic", headers=headers)
    elif method == "PUT":
        response = merged_api.client.put(path, json=SETTINGS_BODY, headers=headers)
    else:
        response = merged_api.client.get(path, headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert len(merged_api.requests) == (token is not None)
    assert merged_api.storage_calls == []


@pytest.mark.parametrize(
    "origin",
    [
        "https://viva-dev.pages.dev",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://pr-20.viva-dev.pages.dev",
        "https://pr-123456.viva-dev.pages.dev",
    ],
)
@pytest.mark.parametrize(
    "method,path,requested_headers",
    [
        ("POST", "/exams/7/documents", "authorization,content-type,x-filename"),
        ("GET", "/exams/7/settings", "authorization"),
        ("PUT", "/exams/7/settings", "authorization,content-type"),
    ],
)
def test_pdf_and_settings_browser_preflights_share_the_allowlist(merged_api, origin, method, path, requested_headers):
    response = merged_api.client.options(
        path,
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": requested_headers,
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert method in response.headers["access-control-allow-methods"].split(", ")
    allowed = {item.strip().lower() for item in response.headers["access-control-allow-headers"].split(",")}
    assert set(requested_headers.split(",")) <= allowed
    assert "access-control-allow-credentials" not in response.headers
    assert merged_api.requests == []
    assert merged_api.storage_calls == []


@pytest.mark.parametrize(
    "origin",
    [
        "http://pr-20.viva-dev.pages.dev",
        "https://pr-20.viva-dev.pages.dev.evil.invalid",
        "https://pr-20.viva-dev.pages.dev@evil.invalid",
        "https://evil-pr-20.viva-dev.pages.dev",
        "https://pr-20.viva-devXpagesYdev",
        "https://pr-20x.viva-dev.pages.dev",
        "https://pr-abc.viva-dev.pages.dev",
    ],
)
def test_preview_origin_lookalikes_are_not_trusted(merged_api, origin):
    response = merged_api.client.options(
        "/exams/7/documents",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type,x-filename",
        },
    )
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers
    assert "access-control-allow-credentials" not in response.headers
    assert merged_api.requests == []
    assert merged_api.storage_calls == []


def test_cors_does_not_enable_unrequested_methods_or_headers(merged_api):
    for method, requested_headers in [("DELETE", "authorization"), ("PUT", "x-admin-role")]:
        response = merged_api.client.options(
            "/exams/7/settings",
            headers={
                "Origin": "https://pr-20.viva-dev.pages.dev",
                "Access-Control-Request-Method": method,
                "Access-Control-Request-Headers": requested_headers,
            },
        )
        assert response.status_code == 400
    assert merged_api.requests == []
    assert merged_api.storage_calls == []
