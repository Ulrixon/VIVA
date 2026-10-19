from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.exam_settings as module
from app import app
from core.auth import CurrentUser, current_user

ACTOR = "11111111-1111-4111-8111-111111111111"
GRADER = "22222222-2222-4222-8222-222222222222"
REVISION = "2026-10-12T14:00:00.123456+00:00"
SNAPSHOT = {
    "exam_id": "9007199254740993", "course_id": "12", "due_at": None,
    "is_published": False, "grader_ids": [GRADER], "updated_at": REVISION,
}
VISIBLE = {
    "exam_id": SNAPSHOT["exam_id"], "course_id": "12", "title": "Synthetic exam",
    "instructions": None, "due_at": None, "is_published": False,
}
BODY = {"due_at": None, "is_published": False, "grader_ids": [GRADER], "expected_updated_at": REVISION}


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(ACTOR, None, "student")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_transport(monkeypatch, handler, configured=True):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    from repositories.exam_settings import exam_settings_repository

    def repository():
        request = SimpleNamespace(scope={"env": SimpleNamespace(
            SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic",
        )} if configured else {})
        return module.ExamSettingsRepository(request)

    app.dependency_overrides[exam_settings_repository] = repository


@pytest.mark.parametrize("method,path,rpc,result", [
    ("GET", "/exams/9007199254740993/settings", "viva_exam_settings_read", SNAPSHOT),
    ("PUT", "/exams/9007199254740993/settings", "viva_exam_settings_save", SNAPSHOT),
    ("GET", "/exams/9007199254740993/graders", "viva_exam_graders_list", [{"id": GRADER, "label": "Synthetic TA", "course_role": "ta"}]),
    ("GET", "/exams/9007199254740993", "viva_exam_read_visible", VISIBLE),
    ("GET", "/exams?course_id=12", "viva_exam_list_visible", [VISIBLE]),
])
def test_authenticated_rpc_uses_verified_actor_and_server_key(client, monkeypatch, method, path, rpc, result):
    calls = []

    def handler(request):
        import json
        calls.append(request)
        payload = json.loads(request.content)
        assert payload["p_actor_id"] == ACTOR
        assert payload.get("p_exam_id", payload.get("p_course_id")) in (SNAPSHOT["exam_id"], "12")
        assert request.headers["apikey"] == "sb_secret_synthetic"
        assert "authorization" not in request.headers
        assert request.url == f"https://db.example/rest/v1/rpc/{rpc}"
        if method == "PUT":
            assert payload["p_expected_updated_at"] == REVISION
            assert payload["p_grader_ids"] == [GRADER]
        return httpx.Response(200, json=result)

    install_transport(monkeypatch, handler)
    response = client.request(method, path, json=BODY if method == "PUT" else None, headers={"Authorization": "Bearer caller-token"})
    assert response.status_code == 200
    assert len(calls) == 1
    assert "sb_secret" not in response.text
    if rpc == "viva_exam_settings_read":
        assert response.json()["exam_id"] == SNAPSHOT["exam_id"]


@pytest.mark.parametrize("changes", [
    {"is_published": "true"}, {"is_published": 1}, {"due_at": "2026-10-12T12:00:00"},
    {"due_at": 123456}, {"due_at": "not a date"}, {"due_at": "2026-02-30T12:00:00Z"},
    {"grader_ids": [GRADER, GRADER.upper()]}, {"grader_ids": ["unknown"]},
    {"grader_ids": None}, {"grader_ids": [1]}, {"grader_ids": [GRADER] * 101},
    {"expected_updated_at": None}, {"expected_updated_at": "2026-10-12"},
    {"actor_id": GRADER}, {"role": "instructor"}, {"course_id": "17"},
])
def test_invalid_input_never_calls_database(client, monkeypatch, changes):
    def handler(request):
        pytest.fail("Invalid input reached database")
    install_transport(monkeypatch, handler)
    response = client.put("/exams/1/settings", json=BODY | changes)
    assert response.status_code == 422


@pytest.mark.parametrize("field", ["due_at", "is_published", "grader_ids", "expected_updated_at"])
def test_full_update_requires_all_fields(client, monkeypatch, field):
    install_transport(monkeypatch, lambda request: pytest.fail("Incomplete update reached database"))
    body = dict(BODY)
    del body[field]
    assert client.put("/exams/1/settings", json=body).status_code == 422


@pytest.mark.parametrize("exam_id", ["0", "-1", "1.0", "01", "letters", "9223372036854775808", "999999999999999999999"])
def test_bad_bigint_never_calls_database(client, monkeypatch, exam_id):
    install_transport(monkeypatch, lambda request: pytest.fail("Invalid ID reached database"))
    assert client.get(f"/exams/{exam_id}/settings").status_code == 422


@pytest.mark.parametrize("status", [401, 403, 404, 409, 422])
def test_permission_and_conflict_errors_are_sanitized(client, monkeypatch, status):
    install_transport(monkeypatch, lambda request: httpx.Response(status, json={
        "code": f"PT{status}", "message": "PRIVATE SQL / sb_secret_synthetic", "details": BODY,
    }))
    response = client.put("/exams/1/settings", json=BODY)
    assert response.status_code == status
    assert "PRIVATE" not in response.text
    assert "sb_secret" not in response.text
    if status == 401:
        assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("status,body", [
    (401, {"code": "PGRST301"}), (403, {"code": "42501"}), (404, {"code": "PGRST202"}),
    (500, {"code": "XX000"}), (503, {"code": "PT403"}), (403, {"code": []}), (403, []), (200, None),
])
def test_upstream_failures_are_not_caller_auth_failures(client, monkeypatch, status, body):
    if status == 200:
        install_transport(monkeypatch, lambda request: httpx.Response(200, text="not JSON"))
    else:
        install_transport(monkeypatch, lambda request: httpx.Response(status, json=body))
    assert client.get("/exams/1/settings").status_code == 503


def test_network_failure_returns_503(client, monkeypatch):
    def handler(request):
        raise httpx.ConnectError("network secrets", request=request)
    install_transport(monkeypatch, handler)
    response = client.get("/exams/1/settings")
    assert response.status_code == 503
    assert "network secrets" not in response.text


def test_missing_secret_fails_closed(client, monkeypatch):
    install_transport(monkeypatch, lambda request: pytest.fail("Unconfigured service made an HTTP request"), configured=False)
    assert client.get("/exams/1/settings").status_code == 503


@pytest.mark.parametrize("path,result", [
    ("/exams/1/settings", {}), ("/exams/1/graders", [{"id": GRADER, "label": "TA", "course_role": ["ta"]}]),
    ("/exams/1", {}), ("/exams?course_id=12", [{}]),
])
def test_malformed_success_response_fails_closed(client, monkeypatch, path, result):
    install_transport(monkeypatch, lambda request: httpx.Response(200, json=result))
    assert client.get(path).status_code == 503


def test_empty_deadline_and_graders_are_allowed(client, monkeypatch):
    import json
    def handler(request):
        assert json.loads(request.content)["p_grader_ids"] == []
        return httpx.Response(200, json=SNAPSHOT | {"grader_ids": []})
    install_transport(monkeypatch, handler)
    assert client.put("/exams/1/settings", json=BODY | {"grader_ids": []}).status_code == 200


@pytest.mark.parametrize("method,path", [
    ("GET", "/exams/1/settings"), ("PUT", "/exams/1/settings"),
    ("GET", "/exams/1/graders"), ("GET", "/exams/1"), ("GET", "/exams?course_id=12"),
])
def test_every_route_requires_authentication(method, path):
    with TestClient(app) as client:
        response = client.request(method, path, json=BODY if method == "PUT" else None)
    assert response.status_code == 401


def test_pages_cors_preflight():
    with TestClient(app) as client:
        response = client.options("/exams/1/settings", headers={
            "Origin": "https://pr-20.viva-dev.pages.dev", "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "authorization,content-type",
        })
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == "https://pr-20.viva-dev.pages.dev"
        response = client.options("/exams/1/settings", headers={
            "Origin": "https://evil.example", "Access-Control-Request-Method": "PUT",
        })
        assert response.status_code == 400
        assert "access-control-allow-origin" not in response.headers
