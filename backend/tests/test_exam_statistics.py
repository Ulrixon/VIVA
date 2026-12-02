import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.exam_statistics as module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
EXAM = "9007199254740993"
GRADED = {"student_id": "00000000-0000-4000-8000-000000000004", "full_name": "Aaron Synthetic",
          "email": "aaron@vt.edu", "submission_id": "73", "status": "graded", "graded": True, "score": "12"}
ABSENT = {"student_id": "00000000-0000-4000-8000-000000000005", "full_name": None,
          "email": "zoe@vt.edu", "submission_id": None, "status": None, "graded": False, "score": None}
REPLY = {
    "exam_id": EXAM, "course_id": "3", "title": "Oral exam 1", "points_possible": "15",
    "summary": {"rostered": 2, "submitted": 1, "graded": 1, "approved": False,
                "mean": "12", "median": "12", "min": "12", "max": "12", "std_dev": "0"},
    "distribution": [{"from_percent": n * 10, "to_percent": n * 10 + 10, "students": int(n == 8)} for n in range(10)],
    "criteria": [{"id": "41", "position": 1, "name": "Content", "max_points": "15", "graded": 1,
                  "mean": "12", "mean_percent": "80", "min": "12", "max": "12"}],
    "review_time": {"submissions": 1, "total_ms": 55000, "mean_ms": 55000, "median_ms": 55000},
    "ai_assist": {"scores": 1, "with_suggestion_available": 1, "started_from_suggestion": 1,
                  "accepted": 1, "overridden": 0, "annotated": 0, "mean_abs_difference": "0"},
    "students": [GRADED, ABSENT],
}
NOTHING_GRADED = REPLY | {
    "summary": REPLY["summary"] | {"graded": 0, "mean": None, "median": None, "min": None, "max": None, "std_dev": None},
    "distribution": [],
    "criteria": [REPLY["criteria"][0] | {"graded": 0, "mean": None, "mean_percent": None, "min": None, "max": None}],
    "review_time": {"submissions": 0, "total_ms": 0, "mean_ms": None, "median_ms": None},
    "ai_assist": {"scores": 0, "with_suggestion_available": 0, "started_from_suggestion": 0,
                  "accepted": 0, "overridden": 0, "annotated": 0, "mean_abs_difference": None},
    "students": [GRADED | {"status": "ready_for_grading", "graded": False, "score": None}, ABSENT],
}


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
    app.dependency_overrides[module.exam_statistics_repository] = lambda: module.ExamStatisticsRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def test_statistics_pass_through(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, REPLY))
    response = client.get(f"/ExamStatistics?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == REPLY
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_exam_statistics"
    assert calls[0].headers["apikey"] == "sb_secret_synthetic"
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": EXAM}


def test_nothing_graded_is_not_an_error(client, monkeypatch):
    install_database(monkeypatch, replying(200, NOTHING_GRADED))
    response = client.get(f"/ExamStatistics?exam_id={EXAM}")
    assert response.status_code == 200
    assert response.json() == NOTHING_GRADED


@pytest.mark.parametrize("query", ["", "exam_id=0", "exam_id=abc", "exam_id=9223372036854775808"])
def test_bad_requests_never_reach_the_database(client, monkeypatch, query):
    calls = install_database(monkeypatch, replying(200, REPLY))
    assert client.get(f"/ExamStatistics?{query}").status_code == 422
    assert calls == []


@pytest.mark.parametrize("db_status,body,status,expected", [
    (404, {"code": "PT404", "message": "x"}, 404, {"detail": "Exam not found", "code": "exam_not_found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "Exam statistics are not permitted"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or missing"}),
    (422, {"code": "PT422", "message": "x"}, 422, {"detail": "A positive exam ID is required"}),
    (409, {"code": "PT409", "message": "x"}, 503, {"detail": "Exam statistics service unavailable"}),
    (400, {"code": "22P02", "message": "secret detail sb_secret_synthetic"}, 503, {"detail": "Exam statistics service unavailable"}),
])
def test_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    response = client.get(f"/ExamStatistics?exam_id={EXAM}")
    assert response.status_code == status
    assert response.json() == expected
    assert (response.headers.get("www-authenticate") == "Bearer") == (status == 401)


@pytest.mark.parametrize("reply", [
    REPLY | {"exam_id": "42"},
    REPLY | {"extra": 1},
    REPLY | {"students": [GRADED | {"password": "x"}, ABSENT]},
    REPLY | {"summary": REPLY["summary"] | {"rostered": "2"}},
    REPLY | {"summary": REPLY["summary"] | {"graded": True}},
    REPLY | {"points_possible": "15.0"},
    REPLY | {"students": [GRADED | {"student_id": "not-a-uuid"}, ABSENT]},
    REPLY | {"students": [GRADED | {"status": "pending"}, ABSENT]},
    REPLY | {"distribution": [{"from_percent": 0, "to_percent": 10}]},
    [REPLY],
])
def test_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    response = client.get(f"/ExamStatistics?exam_id={EXAM}")
    assert response.status_code == 503
    assert response.json() == {"detail": "Unexpected exam statistics response"}
    assert "aaron" not in response.text.lower()


def test_unreachable_database_is_503(client, monkeypatch):
    def fail(request):
        raise httpx.ConnectError("down")
    install_database(monkeypatch, fail)
    assert client.get(f"/ExamStatistics?exam_id={EXAM}").status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    section = schema[schema.index("-- 34. SERVER-ONLY EXAM STATISTICS"):schema.index("-- 35. SERVER-ONLY TA DRIFT READ")]
    for code in ("PT401", "PT403", "PT404", "PT422"):
        assert set(re.findall(rf"ERRCODE = '{code}', MESSAGE = '([^']*)'", section)) == {module.CODES[code][2]}


def test_an_admin_reaches_the_course_check(client, monkeypatch):
    # Roles and Permissions §4: an admin who teaches gets course access through an instructor enrollment.
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "admin")
    calls = install_database(monkeypatch, replying(200, REPLY))
    assert client.get(f"/ExamStatistics?exam_id={EXAM}").status_code == 200
    assert json.loads(calls[0].content) == {"p_actor_id": USER, "p_exam_id": EXAM}
