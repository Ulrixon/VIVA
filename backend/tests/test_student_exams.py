import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.student_exams as module
from app import app
from core.auth import CurrentUser, current_user

STUDENT = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
EXAM = {
    "exam_id": "9007199254740993", "course_id": "12", "title": "Synthetic oral exam",
    "due_at": "2026-11-01T20:00:00.000000Z", "is_published": True,
    "submission": {"submission_id": "21", "status": "uploaded"},
}
UNDATED = EXAM | {"exam_id": "9007199254740994", "due_at": None, "submission": None}
RESULT = {"student_id": STUDENT, "exams": [EXAM, UNDATED]}


def signed_in(role="student"):
    app.dependency_overrides[current_user] = lambda: CurrentUser(STUDENT, None, role)


@pytest.fixture
def client():
    signed_in()
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_transport(monkeypatch, handler, configured=True):
    original = httpx.AsyncClient
    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))

    def repository():
        request = SimpleNamespace(scope={"env": SimpleNamespace(
            SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic",
        )} if configured else {})
        return module.StudentExamsRepository(request)

    app.dependency_overrides[module.student_exams_repository] = repository


def test_lists_exams_for_the_verified_student_with_the_server_key(client, monkeypatch):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json=RESULT)

    install_transport(monkeypatch, handler)
    # A student ID in the query string must not change whose exams are read.
    response = client.get(f"/Exams?student_id={OTHER}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["student_id"] == STUDENT
    assert [item["exam_id"] for item in body["exams"]] == [EXAM["exam_id"], UNDATED["exam_id"]]
    assert body["exams"][0]["submission"] == EXAM["submission"]
    assert body["exams"][1]["submission"] is None
    assert body["exams"][1]["due_at"] is None
    assert len(calls) == 1
    request = calls[0]
    assert str(request.url) == "https://db.example/rest/v1/rpc/viva_student_exams_list"
    assert request.headers["apikey"] == "sb_secret_synthetic"
    assert "authorization" not in request.headers
    assert json.loads(request.content) == {"p_actor_id": STUDENT}


def test_response_matches_the_frontend_shape_exactly(client, monkeypatch):
    install_transport(monkeypatch, lambda request: httpx.Response(200, json=RESULT))
    body = client.get("/Exams").json()
    assert set(body) == {"student_id", "exams"}
    for item in body["exams"]:
        assert set(item) == {"exam_id", "course_id", "title", "due_at", "is_published", "submission"}
    assert set(body["exams"][0]["submission"]) == {"submission_id", "status"}
    assert body["exams"][0]["due_at"].startswith("2026-11-01T20:00:00")


def test_no_exams_is_an_empty_list(client, monkeypatch):
    install_transport(monkeypatch, lambda request: httpx.Response(200, json={"student_id": STUDENT, "exams": []}))
    response = client.get("/Exams")
    assert response.status_code == 200
    assert response.json() == {"student_id": STUDENT, "exams": []}


@pytest.mark.parametrize("role", ["instructor", "admin", "ta"])
def test_non_student_accounts_get_403_without_a_database_call(client, monkeypatch, role):
    signed_in(role)
    install_transport(monkeypatch, lambda request: pytest.fail("Non-student reached the database"))
    response = client.get("/Exams")
    assert response.status_code == 403


def test_requires_authentication():
    with TestClient(app) as client:
        response = client.get("/Exams")
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_inactive_account_is_401_and_sanitized(client, monkeypatch):
    install_transport(monkeypatch, lambda request: httpx.Response(401, json={
        "code": "PT401", "message": "PRIVATE SQL / sb_secret_synthetic",
    }))
    response = client.get("/Exams")
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert "PRIVATE" not in response.text
    assert "sb_secret" not in response.text


@pytest.mark.parametrize("status,body", [
    (401, {"code": "PGRST301"}), (403, {"code": "42501"}), (404, {"code": "PGRST202"}),
    (500, {"code": "XX000"}), (503, {"code": "PT401"}), (403, {"code": "PT403"}), (403, []), (200, None),
])
def test_upstream_failures_are_503_not_caller_auth_failures(client, monkeypatch, status, body):
    if status == 200:
        install_transport(monkeypatch, lambda request: httpx.Response(200, text="not JSON"))
    else:
        install_transport(monkeypatch, lambda request: httpx.Response(status, json=body))
    assert client.get("/Exams").status_code == 503


@pytest.mark.parametrize("result", [
    {},
    [],
    {"student_id": STUDENT},
    {"student_id": OTHER, "exams": [EXAM]},
    RESULT | {"extra": True},
    {"student_id": STUDENT, "exams": [EXAM | {"is_published": False}]},
    {"student_id": STUDENT, "exams": [EXAM | {"instructions": "hidden field"}]},
    {"student_id": STUDENT, "exams": [EXAM | {"due_at": "2026-11-01T20:00:00"}]},
    {"student_id": STUDENT, "exams": [EXAM | {"exam_id": 9007199254740993}]},
    {"student_id": STUDENT, "exams": [EXAM | {"submission": {"submission_id": "21", "status": "deleted"}}]},
    {"student_id": STUDENT, "exams": [EXAM, EXAM]},
    {"student_id": STUDENT, "exams": [EXAM, UNDATED | {"submission": EXAM["submission"]}]},
])
def test_malformed_or_foreign_replies_fail_closed(client, monkeypatch, result):
    install_transport(monkeypatch, lambda request: httpx.Response(200, json=result))
    response = client.get("/Exams")
    assert response.status_code == 503
    assert "hidden field" not in response.text


def test_network_failure_returns_503(client, monkeypatch):
    def handler(request):
        raise httpx.ConnectError("network secrets", request=request)
    install_transport(monkeypatch, handler)
    response = client.get("/Exams")
    assert response.status_code == 503
    assert "network secrets" not in response.text


def test_missing_secret_fails_closed(client, monkeypatch):
    install_transport(monkeypatch, lambda request: pytest.fail("Unconfigured service made an HTTP request"), configured=False)
    assert client.get("/Exams").status_code == 503


def test_uppercase_student_route_and_lowercase_course_route_both_exist():
    paths = app.openapi()["paths"]
    assert "get" in paths["/Exams"]
    assert "get" in paths["/exams"]


def test_pages_cors_preflight_allows_the_student_list():
    with TestClient(app) as client:
        response = client.options("/Exams", headers={
            "Origin": "https://pr-23.viva-dev.pages.dev", "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://pr-23.viva-dev.pages.dev"


# --- GET /StudentExam (schema section 26) -----------------------------------

CONTENT = {
    "exam_id": "9007199254740993", "course_id": "12", "title": "Synthetic oral exam", "instructions": "Explain your reasoning.",
    "due_at": "2026-11-01T20:00:00.000000Z",
    "questions": [{"question_id": "31", "question_number": 1, "prompt": "Explain stacks."},
                  {"question_id": "32", "question_number": 2, "prompt": "Explain queues."}],
}


def test_reads_one_exam_for_the_verified_student(client, monkeypatch):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json=CONTENT)

    install_transport(monkeypatch, handler)
    response = client.get(f"/StudentExam?exam_id=9007199254740993&student_id={OTHER}")
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == CONTENT | {"due_at": "2026-11-01T20:00:00Z"}
    [request] = calls
    assert str(request.url) == "https://db.example/rest/v1/rpc/viva_student_exam_read"
    assert json.loads(request.content) == {"p_actor_id": STUDENT, "p_exam_id": "9007199254740993"}


def test_an_empty_exam_and_no_deadline_are_valid(client, monkeypatch):
    install_transport(monkeypatch, lambda r: httpx.Response(200, json=CONTENT | {"questions": [], "due_at": None, "instructions": None}))
    body = client.get("/StudentExam?exam_id=9007199254740993").json()
    assert [body["questions"], body["due_at"], body["instructions"]] == [[], None, None]


@pytest.mark.parametrize("reply", [
    CONTENT | {"exam_id": "9007199254740994"},
    CONTENT | {"sample_answer": "SECRET"},
    CONTENT | {"questions": [CONTENT["questions"][0] | {"sample_answer": "SECRET"}]},
    CONTENT | {"questions": list(reversed(CONTENT["questions"]))},
    CONTENT | {"questions": [CONTENT["questions"][0], CONTENT["questions"][0]]},
    [CONTENT],
])
def test_unexpected_replies_are_503_without_their_content(client, monkeypatch, reply):
    install_transport(monkeypatch, lambda r: httpx.Response(200, json=reply))
    response = client.get("/StudentExam?exam_id=9007199254740993")
    assert response.status_code == 503 and "SECRET" not in response.text


@pytest.mark.parametrize("status, code, expected", [
    (404, "PT404", 404), (422, "PT422", 422), (401, "PT401", 401), (403, "PT404", 503), (500, "XX000", 503),
])
def test_database_refusals_map_to_fixed_replies(client, monkeypatch, status, code, expected):
    install_transport(monkeypatch, lambda r: httpx.Response(status, json={"code": code, "message": "secret detail"}))
    response = client.get("/StudentExam?exam_id=7")
    assert response.status_code == expected and "secret" not in response.text


@pytest.mark.parametrize("query", ["", "?exam_id=0", "?exam_id=abc", "?exam_id=99999999999999999999", "?exam_id=9223372036854775808"])
def test_invalid_exam_ids_never_reach_the_database(client, monkeypatch, query):
    calls = []
    install_transport(monkeypatch, lambda r: calls.append(r) or httpx.Response(200, json=CONTENT))
    assert client.get("/StudentExam" + query).status_code == 422
    assert calls == []


def test_schema_messages_match_the_repository():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 26. SERVER-ONLY STUDENT EXAM READ"):schema.index("-- 27. SERVER-ONLY ATOMIC")]
    assert set(re.findall(r"ERRCODE = '(PT40[34]|PT422)', MESSAGE = '([^']*)'", section)) == {
        ("PT404", "Exam not found"), ("PT422", "A positive exam ID is required"),
    }
