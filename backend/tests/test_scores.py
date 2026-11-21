import json
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import repositories.scores as module
from app import app
from core.auth import CurrentUser, current_user

USER = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
BODY = {
    "submission_id": "42", "criterion_id": "7", "points": "8.50", "decision": "overridden",
    "comment": "Explained push/pop but not why LIFO matters.", "ai_suggestion_id": "301", "time_spent_ms": 41000,
}
SCORE = {
    "score_id": "900", "submission_id": "42", "criterion_id": "7", "grader_id": USER, "is_main_grader": True,
    "points": "8.50", "decision": "overridden", "comment": "Explained push/pop but not why LIFO matters.",
    "ai_suggestion_id": "301", "created_at": "2026-11-05T15:02:11Z", "updated_at": "2026-11-05T15:09:40Z",
}


@pytest.fixture
def client():
    # A TA's account role is student; the SQL function decides by course role.
    app.dependency_overrides[current_user] = lambda: CurrentUser(USER, None, "student")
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
    app.dependency_overrides[module.scores_repository] = lambda: module.ScoresRepository(
        SimpleNamespace(scope={"env": SimpleNamespace(SUPABASE_URL="https://db.example/", SUPABASE_SECRET_KEY="sb_secret_synthetic")})
    )
    return calls


def replying(status, body):
    return lambda request: httpx.Response(status, json=body)


def test_submit_returns_the_score(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, SCORE))
    response = client.post("/SubmitScore", json=BODY)
    assert response.status_code == 200 and response.json() == SCORE
    assert response.headers["cache-control"] == "no-store"
    assert str(calls[0].url) == "https://db.example/rest/v1/rpc/viva_score_submit"
    assert json.loads(calls[0].content) == {
        "p_actor_id": USER, "p_submission_id": "42", "p_criterion_id": "7", "p_points": "8.50",
        "p_decision": "overridden", "p_comment": "Explained push/pop but not why LIFO matters.",
        "p_ai_suggestion_id": "301", "p_time_spent_ms": 41000, "p_take_over": False,
    }


MARK = {"start_ms": 0, "end_ms": 1500, "criterion_id": "7", "note": "Explains LIFO"}


@pytest.mark.parametrize("intervals, sent", [
    ([MARK, MARK | {"criterion_id": None, "note": "   "}],
     [MARK, MARK | {"criterion_id": None, "note": None}]),
    ([{"start_ms": 5, "end_ms": 6}], [{"start_ms": 5, "end_ms": 6, "criterion_id": None, "note": None}]),
    ([], []),
])
def test_intervals_are_sent(client, monkeypatch, intervals, sent):
    calls = install_database(monkeypatch, replying(200, SCORE))
    assert client.post("/SubmitScore", json=BODY | {"intervals": intervals}).status_code == 200
    assert json.loads(calls[0].content)["p_intervals"] == sent


def test_no_intervals_sends_no_argument(client, monkeypatch):
    # Keeps the call valid against a database whose viva_score_submit predates p_intervals.
    calls = install_database(monkeypatch, replying(200, SCORE))
    assert client.post("/SubmitScore", json=BODY | {"intervals": None}).status_code == 200
    assert "p_intervals" not in json.loads(calls[0].content)


def test_optional_fields_default_and_points_accept_numbers(client, monkeypatch):
    reply = SCORE | {"points": "8.00", "decision": "accepted", "comment": None, "ai_suggestion_id": None}
    calls = install_database(monkeypatch, replying(200, reply))
    body = {"submission_id": "42", "criterion_id": "7", "points": 8, "decision": "accepted", "comment": "   ", "take_over": True}
    assert client.post("/SubmitScore", json=body).status_code == 200
    sent = json.loads(calls[0].content)
    assert sent["p_points"] == "8.00" and sent["p_comment"] is None and sent["p_ai_suggestion_id"] is None
    assert sent["p_time_spent_ms"] is None and sent["p_take_over"] is True


@pytest.mark.parametrize("points", ["-0", -0.0, "-0.00"])
def test_negative_zero_is_sent_and_checked_as_zero(client, monkeypatch, points):
    # "-0" passes ge=0; sending "-0.00" made the reply check fail after the save.
    calls = install_database(monkeypatch, replying(200, SCORE | {"points": "0.00"}))
    assert client.post("/SubmitScore", json=BODY | {"points": points}).status_code == 200
    assert json.loads(calls[0].content)["p_points"] == "0.00"


@pytest.mark.parametrize("change", [
    {"submission_id": "0"}, {"criterion_id": "abc"}, {"submission_id": 42},
    {"submission_id": "9223372036854775808"}, {"criterion_id": "9223372036854775808"},
    {"ai_suggestion_id": "9223372036854775808"},
    {"points": "-1"}, {"points": "8.505"}, {"points": "1000.00"}, {"points": True}, {"points": "NaN"},
    {"decision": "rejected"}, {"time_spent_ms": -1}, {"time_spent_ms": 1.5}, {"time_spent_ms": 2147483648},
    {"take_over": "yes"}, {"comment": "bad\u0000text"}, {"unknown": 1},
    {"intervals": [MARK | {"end_ms": 0}]}, {"intervals": [MARK | {"start_ms": -1}]},
    {"intervals": [MARK | {"start_ms": "0"}]}, {"intervals": [MARK | {"end_ms": 2147483648}]},
    {"intervals": [MARK | {"criterion_id": "0"}]}, {"intervals": [MARK | {"note": "x" * 501}]},
    {"intervals": [MARK | {"extra": 1}]}, {"intervals": [MARK] * 101}, {"intervals": MARK},
])
def test_bad_bodies_never_reach_the_database(client, monkeypatch, change):
    calls = install_database(monkeypatch, replying(200, SCORE))
    assert client.post("/SubmitScore", json=BODY | change).status_code == 422
    assert calls == []


def test_grader_id_in_the_body_is_ignored(client, monkeypatch):
    calls = install_database(monkeypatch, replying(200, SCORE))
    assert client.post("/SubmitScore", json=BODY | {"grader_id": OTHER}).status_code == 200
    sent = json.loads(calls[0].content)
    assert sent["p_actor_id"] == USER and OTHER not in calls[0].content.decode()


@pytest.mark.parametrize("missing", ["submission_id", "criterion_id", "points", "decision"])
def test_required_fields(client, monkeypatch, missing):
    calls = install_database(monkeypatch, replying(200, SCORE))
    body = {key: value for key, value in BODY.items() if key != missing}
    assert client.post("/SubmitScore", json=body).status_code == 422
    assert calls == []


def test_non_json_body_is_415(client, monkeypatch):
    install_database(monkeypatch, replying(200, SCORE))
    assert client.post("/SubmitScore", content=b"x", headers={"Content-Type": "text/plain"}).status_code == 415


@pytest.mark.parametrize("db_status,body,status,expected", [
    (409, {"code": "PT409", "message": "Grades for this exam are approved"}, 409,
     {"detail": "Grades for this exam are approved", "code": "grades_locked"}),
    (409, {"code": "PT409", "message": "Submission is graded by another grader"}, 409,
     {"detail": "Submission is graded by another grader", "code": "graded_by_another_grader"}),
    (409, {"code": "PT409", "message": "other"}, 503, {"detail": "Score service unavailable"}),
    (422, {"code": "PT422", "message": "Points exceed the criterion maximum"}, 422,
     {"detail": "Points exceed the criterion maximum"}),
    (422, {"code": "PT422", "message": "sb_secret_synthetic"}, 422, {"detail": "Score is not valid for this submission"}),
    (404, {"code": "PT404", "message": "x"}, 404, {"detail": "Submission not found"}),
    (403, {"code": "PT403", "message": "x"}, 403, {"detail": "Scoring is not permitted"}),
    (401, {"code": "PT401", "message": "x"}, 401, {"detail": "Account is inactive or unavailable"}),
    (403, {"code": "PT404", "message": "x"}, 503, {"detail": "Score service unavailable"}),
    (400, {"code": "22P02", "message": "sb_secret_synthetic"}, 503, {"detail": "Score service unavailable"}),
])
def test_database_errors(client, monkeypatch, db_status, body, status, expected):
    install_database(monkeypatch, replying(db_status, body))
    response = client.post("/SubmitScore", json=BODY)
    assert response.status_code == status and response.json() == expected
    if status == 401:
        assert response.headers["www-authenticate"] == "Bearer"


def test_database_unreachable_is_503(client, monkeypatch):
    def fail(request):
        raise httpx.ConnectError("down")
    install_database(monkeypatch, fail)
    assert client.post("/SubmitScore", json=BODY).status_code == 503


@pytest.mark.parametrize("reply", [
    SCORE | {"submission_id": "43"},
    SCORE | {"criterion_id": "8"},
    SCORE | {"grader_id": OTHER},
    SCORE | {"decision": "accepted"},
    SCORE | {"points": "8.5"},
    SCORE | {"extra": 1},
    [SCORE],
])
def test_unexpected_replies_are_503(client, monkeypatch, reply):
    install_database(monkeypatch, replying(200, reply))
    assert client.post("/SubmitScore", json=BODY).status_code == 503


def test_passed_on_messages_match_the_schema():
    schema = (Path(__file__).parents[2] / "database" / "viva_schema.sql").read_text()
    start = schema.index("CREATE OR REPLACE FUNCTION public.viva_score_submit(")
    function = schema[start:schema.index("$$;", start)]
    assert set(re.findall(r"ERRCODE = 'PT409', MESSAGE = '([^']*)'", function)) == set(module.PT409_MESSAGES)
    assert set(re.findall(r"ERRCODE = 'PT422', MESSAGE = '([^']*)'", function)) == module.PT422_MESSAGES
