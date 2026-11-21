import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.grade_approval as module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
EXAM = "9007199254740993"
A = {"submission_id": "21", "student_id": "00000000-0000-4000-8000-000000000011", "full_name": "Aaron Synthetic",
     "email": "aaron@vt.edu", "status": "ready_for_grading", "scored": 2, "score": "14.5", "complete": True}
B = {"submission_id": "22", "student_id": "00000000-0000-4000-8000-000000000012", "full_name": None,
     "email": "beth@vt.edu", "status": "transcribing", "scored": 0, "score": None, "complete": False}
STATE = {"exam_id": EXAM, "title": "Oral exam 1", "criteria_count": 2, "points_possible": "17.5", "rostered": 3,
         "approval": None, "submissions": [A, B]}
APPROVAL = {"approved_at": "2026-11-20T15:04:05Z", "approved_by": {"full_name": "Synthetic Instructor", "email": "prof@vt.edu"}}
APPROVED = STATE | {"approval": APPROVAL, "submissions": [A | {"status": "approved"}]}


@pytest.fixture
def client():
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "instructor")
    with TestClient(app) as result:
        yield result
    app.dependency_overrides.clear()


def install_database(monkeypatch, handler):
    calls = []
    original = httpx.AsyncClient

    def record(request):
        calls.append(request)
        return handler(request)

    monkeypatch.setattr(module, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(record), **kw))
    app.dependency_overrides[module.grade_approval_repository] = lambda: module.GradeApprovalRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def approve(client, body=None):
    return client.post("/ApproveGrades", json={"exam_id": EXAM} if body is None else body)


def test_read_returns_the_state(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, STATE))
    response = client.get(f"/GradeApproval?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.json() == STATE
    assert response.headers["cache-control"] == "no-store"
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_grade_approval_read"
    assert calls[0].headers["apikey"] == "sb_secret_synthetic"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": EXAM}


def test_read_of_an_approved_exam(client, monkeypatch):
    install_database(monkeypatch, replying(200, APPROVED | {"approval": APPROVAL | {"approved_by": None}}))
    assert client.get(f"/GradeApproval?exam_id={EXAM}").json()["approval"]["approved_by"] is None


def test_approve_returns_the_approved_state(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, APPROVED))
    response = approve(client)
    assert response.status_code == 200
    assert response.json() == APPROVED
    assert response.headers["cache-control"] == "no-store"
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_grade_approve"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": EXAM}


@pytest.mark.parametrize("query", ["", "exam_id=0", "exam_id=abc", "exam_id=9223372036854775808"])
def test_bad_read_requests_never_reach_the_database(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, STATE))
    assert client.get(f"/GradeApproval?{query}").status_code == 422
    assert calls == []


@pytest.mark.parametrize("body", [{}, {"exam_id": 7}, {"exam_id": "0"}, {"exam_id": "9223372036854775808"},
                                  {"exam_id": EXAM, "approved_by": USER}, []])
def test_bad_approve_requests_never_reach_the_database(client, monkeypatch, body):
    calls = install_database(monkeypatch, replying(200, APPROVED))
    assert approve(client, body).status_code == 422
    assert calls == []


def test_approve_needs_json(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, APPROVED))
    assert client.post("/ApproveGrades", content=f"exam_id={EXAM}",
                       headers={"Content-Type": "application/x-www-form-urlencoded"}).status_code == 415
    assert calls == []


@pytest.mark.parametrize("db_status,body,status,expected", [
    (409, {"code": "PT409", "message": "Grades for this exam are already approved"}, 409,
     {"detail": "Grades for this exam are already approved", "code": "already_approved"}),
    (409, {"code": "PT409", "message": "Grades for this exam are incomplete"}, 409,
     {"detail": "Grades for this exam are incomplete", "code": "grades_incomplete"}),
    (409, {"code": "PT409", "message": "There are no submissions to approve"}, 409,
     {"detail": "There are no submissions to approve", "code": "nothing_to_approve"}),
    (409, {"code": "PT409", "message": "something else"}, 503, {"detail": "Grade approval service unavailable"}),
    (404, {"code": "PT404", "message": "Exam not found"}, 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "Grade approval is not permitted"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or unavailable"}),
    (422, {"code": "PT422", "message": "x"}, 422, {"detail": "A positive exam ID is required"}),
    (400, {"code": "22P02", "message": "secret detail sb_secret_synthetic"}, 503, {"detail": "Grade approval service unavailable"}),
])
def test_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    for response in (approve(client), client.get(f"/GradeApproval?exam_id={EXAM}")):
        assert response.status_code == status
        assert response.json() == expected
        assert (response.headers.get("www-authenticate") == "Bearer") == (status == 401)


@pytest.mark.parametrize("reply", [
    STATE | {"exam_id": "42"},
    STATE | {"extra": 1},
    STATE | {"submissions": [A, A]},
    STATE | {"submissions": [A | {"scored": 3}]},
    STATE | {"submissions": [A | {"complete": False}]},
    STATE | {"submissions": [B | {"complete": True}]},
    STATE | {"submissions": [A | {"score": "14.50"}]},
    STATE | {"submissions": [A | {"scored": "2"}]},
    STATE | {"submissions": [A | {"status": "done"}]},
    STATE | {"criteria_count": 0, "submissions": [A]},
    STATE | {"approval": {"approved_at": "yesterday", "approved_by": None}},
    STATE | {"points_possible": 17.5},
    [STATE],
])
def test_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    response = client.get(f"/GradeApproval?exam_id={EXAM}")
    assert response.status_code == 503
    assert "aaron" not in response.text.lower()


@pytest.mark.parametrize("reply", [
    STATE,  # no approval
    APPROVED | {"submissions": []},
    APPROVED | {"submissions": [A]},  # not approved status
])
def test_an_approval_reply_that_is_not_approved_is_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    assert approve(client).status_code == 503


def test_unreachable_database_is_503(client, monkeypatch):
    def fail(request):
        raise httpx.ConnectError("down")
    install_database(monkeypatch, fail)
    assert approve(client).status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 28. SERVER-ONLY GRADE APPROVAL"):schema.index("-- 29. SERVER-ONLY PRELIMINARY GRADING JOBS")]
    assert set(re.findall(r"ERRCODE = 'PT409', MESSAGE = '([^']*)'", section)) == set(module.PT409_MESSAGES)
    assert set(re.findall(r"ERRCODE = 'PT422', MESSAGE = '([^']*)'", section)) == {module.CODES["PT422"][2]}
