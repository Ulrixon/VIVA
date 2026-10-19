import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.exam_settings as module
from app import app
from core.auth import CurrentUser, current_user
from repositories.exam_settings import exam_settings_repository

ACTOR = "11111111-1111-4111-8111-111111111111"
EXAM = "9007199254740993"
ROSTER = {
    "exam_id": EXAM, "revision": "0" * 32,
    "roster": [{"email": "synthetic-a@vt.edu", "full_name": None, "status": "invited"}],
}
COUNTS = {"added": 0, "invited": 1, "removed": 0, "skipped": 0}
UPLOAD = {"exam_id": EXAM, "students": [{"email": "synthetic-a@vt.edu"}]}


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(ACTOR, None, "instructor")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_rpc(monkeypatch, status=200, body=None):
    """Answer every RPC with (status, body) and record (name, payload) per call."""
    calls = []

    def handler(request):
        calls.append((request.url.path.rsplit("/", 1)[-1], json.loads(request.content)))
        return httpx.Response(status, json=body)

    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    env = SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")
    app.dependency_overrides[exam_settings_repository] = lambda: module.ExamSettingsRepository(SimpleNamespace(scope={"env": env}))
    return calls


def test_get_reads_roster_with_verified_actor(client, monkeypatch):
    calls = install_rpc(monkeypatch, body=ROSTER)
    response = client.get(f"/StudentList?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.json() == ROSTER
    assert response.headers["cache-control"] == "no-store"
    assert calls == [("viva_roster_read", {"p_exam_id": EXAM, "p_actor_id": ACTOR})]


def test_post_passes_raw_emails_and_drops_removed(client, monkeypatch):
    calls = install_rpc(monkeypatch, body=ROSTER | COUNTS | {"rejected": []})
    body = {"exam_id": EXAM, "students": [{"email": " A@VT.EDU ", "full_name": "x", "sis_user_id": "1"}]}
    response = client.post("/UploadStudentList", json=body)
    assert response.status_code == 200
    assert response.json() == ROSTER | {"added": 0, "invited": 1, "skipped": 0, "rejected": []}
    assert response.headers["cache-control"] == "no-store"
    assert calls == [("viva_roster_write", {
        "p_exam_id": EXAM, "p_actor_id": ACTOR, "p_add": [" A@VT.EDU "], "p_remove": [], "p_expected_revision": None,
    })]


def test_post_returns_rejected_rows(client, monkeypatch):
    rejected = [{"index": 1, "code": "duplicate_email"}]
    install_rpc(monkeypatch, body=ROSTER | COUNTS | {"rejected": rejected})
    response = client.post("/UploadStudentList", json=UPLOAD)
    assert response.status_code == 200
    assert response.json() == ROSTER | {"added": 0, "invited": 1, "skipped": 0, "rejected": rejected}


def test_post_without_rejected_is_503(client, monkeypatch):
    install_rpc(monkeypatch, body=ROSTER | COUNTS)
    assert client.post("/UploadStudentList", json=UPLOAD).status_code == 503


def test_put_invalid_rows(client, monkeypatch):
    errors = [{"index": 1, "code": "duplicate_email"}]
    install_rpc(monkeypatch, body={"errors": errors})
    response = client.put("/UpdateStudentList", json=UPDATE)
    assert response.status_code == 422
    assert response.json() == {"detail": "Some roster entries are invalid", "code": "invalid_rows", "errors": errors}


@pytest.mark.parametrize("pt,status,body", [
    ("PT404", 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    ("PT403", 403, {"detail": "Insufficient exam permissions"}),
    ("PT401", 401, {"detail": "Account is inactive or unavailable"}),
])
def test_rpc_errors_map_to_contract(client, monkeypatch, pt, status, body):
    install_rpc(monkeypatch, status=status, body={"code": pt, "message": "database text"})
    for response in (client.get(f"/StudentList?exam_id={EXAM}"), client.post("/UploadStudentList", json=UPLOAD)):
        assert response.status_code == status
        assert response.json() == body
        assert (response.headers.get("www-authenticate") == "Bearer") == (status == 401)


@pytest.mark.parametrize("students", [
    [], [{"email": "a@vt.edu"}] * 1001, [{"email": "a@vt.edu", "extra": 1}], [{"email": None}],
])
def test_post_schema_rejects(client, monkeypatch, students):
    calls = install_rpc(monkeypatch, body=ROSTER | COUNTS)
    response = client.post("/UploadStudentList", json={"exam_id": EXAM, "students": students})
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)
    assert calls == []


def test_bigint_guard(client, monkeypatch):
    calls = install_rpc(monkeypatch, body=ROSTER)
    too_big = "9223372036854775808"
    assert client.get(f"/StudentList?exam_id={too_big}").status_code == 422
    assert client.post("/UploadStudentList", json=UPLOAD | {"exam_id": too_big}).status_code == 422
    assert calls == []


def test_unexpected_reply_is_503(client, monkeypatch):
    install_rpc(monkeypatch, body={"exam_id": EXAM})
    assert client.get(f"/StudentList?exam_id={EXAM}").status_code == 503
    assert client.post("/UploadStudentList", json=UPLOAD).status_code == 503


def test_routes_require_token():
    with TestClient(app) as anonymous:
        for method, path in [("GET", f"/StudentList?exam_id={EXAM}"), ("POST", "/UploadStudentList"), ("PUT", "/UpdateStudentList")]:
            response = anonymous.request(method, path)
            assert response.status_code == 401, path
            assert response.headers["www-authenticate"] == "Bearer"


UPDATE = {"exam_id": EXAM, "expected_revision": "r1", "add": [{"email": "a@vt.edu"}], "remove": ["b@vt.edu"]}


def test_put_maps_add_remove_and_revision(client, monkeypatch):
    calls = install_rpc(monkeypatch, body=ROSTER | COUNTS)
    response = client.put("/UpdateStudentList", json=UPDATE)
    assert response.status_code == 200
    assert response.json() == ROSTER | COUNTS
    assert response.headers["cache-control"] == "no-store"
    assert calls == [("viva_roster_write", {
        "p_exam_id": EXAM, "p_actor_id": ACTOR, "p_add": ["a@vt.edu"], "p_remove": ["b@vt.edu"], "p_expected_revision": "r1",
    })]


def test_put_stale_revision(client, monkeypatch):
    install_rpc(monkeypatch, status=409, body={"code": "PT409", "message": "database text"})
    response = client.put("/UpdateStudentList", json=UPDATE)
    assert response.status_code == 409
    assert response.json() == {"detail": "Roster changed; reload before saving your changes", "code": "roster_changed"}


@pytest.mark.parametrize("changes", [
    {"add": [], "remove": []},
    {"add": [{"email": "a@vt.edu"}] * 600, "remove": ["b@vt.edu"] * 401},
    {"expected_revision": ""},
    {"remove": [None]},
])
def test_put_schema_rejects(client, monkeypatch, changes):
    calls = install_rpc(monkeypatch, body=ROSTER | COUNTS)
    response = client.put("/UpdateStudentList", json=UPDATE | changes)
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)
    assert calls == []
